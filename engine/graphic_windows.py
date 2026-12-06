"""Windows primitives for descriptor-scoped assets and owned browser processes."""
from __future__ import annotations

import _winapi
import ctypes
from ctypes import wintypes as w
import msvcrt
import os
from pathlib import PureWindowsPath
import stat
import subprocess
import sys
import threading
import time

KERNEL = ctypes.WinDLL("kernel32", use_last_error=True)


def api(name, result, *arguments):
    function = getattr(KERNEL, name)
    function.restype = result
    function.argtypes = arguments
    return function


def checked(value):
    if not value:
        raise ctypes.WinError(ctypes.get_last_error())
    return value


def final_path(fd):
    get_path = api("GetFinalPathNameByHandleW", w.DWORD, w.HANDLE, w.LPWSTR, w.DWORD, w.DWORD)
    handle = msvcrt.get_osfhandle(fd)
    size = checked(get_path(handle, None, 0, 0))
    buffer = ctypes.create_unicode_buffer(size)
    checked(get_path(handle, buffer, size, 0))
    path = buffer.value
    return "\\\\" + path[8:] if path.startswith("\\\\?\\UNC\\") else path.removeprefix("\\\\?\\")


def file_response(mode, expected, root, *allowed):
    with open(expected, "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            return 3
        actual = PureWindowsPath(final_path(stream.fileno())).parts
        if actual != PureWindowsPath(expected).parts:
            return 3
        scope = PureWindowsPath(root).parts
        directories = [PureWindowsPath(path).parts for path in allowed]
        if actual[:len(scope)] != scope:
            return 3
        if not any(actual[:len(parts)] == parts for parts in directories):
            return 3
        if mode == "GET":
            while data := stream.read(65536):
                sys.stdout.buffer.write(data)
    return 0


class BasicLimits(ctypes.Structure):
    _fields_ = [("process_time", ctypes.c_longlong), ("job_time", ctypes.c_longlong),
                ("flags", w.DWORD), ("working_min", ctypes.c_size_t),
                ("working_max", ctypes.c_size_t), ("active_limit", w.DWORD),
                ("affinity", ctypes.c_size_t), ("priority", w.DWORD), ("scheduling", w.DWORD)]


class IoCounters(ctypes.Structure):
    _fields_ = [(name, ctypes.c_ulonglong) for name in ("reads", "writes", "other", "read_bytes", "write_bytes", "other_bytes")]


class ExtendedLimits(ctypes.Structure):
    _fields_ = [("basic", BasicLimits), ("io", IoCounters), ("process_memory", ctypes.c_size_t),
                ("job_memory", ctypes.c_size_t), ("peak_process", ctypes.c_size_t), ("peak_job", ctypes.c_size_t)]


class Accounting(ctypes.Structure):
    _fields_ = [("total_user", ctypes.c_longlong), ("total_kernel", ctypes.c_longlong),
                ("period_user", ctypes.c_longlong), ("period_kernel", ctypes.c_longlong),
                ("faults", w.DWORD), ("total", w.DWORD), ("active", w.DWORD), ("terminated", w.DWORD)]


def browser(args):
    create = api("CreateJobObjectW", w.HANDLE, ctypes.c_void_p, w.LPCWSTR)
    configure = api("SetInformationJobObject", w.BOOL, w.HANDLE, w.INT, ctypes.c_void_p, w.DWORD)
    assign = api("AssignProcessToJobObject", w.BOOL, w.HANDLE, w.HANDLE)
    resume = api("ResumeThread", w.DWORD, w.HANDLE)
    terminate = api("TerminateJobObject", w.BOOL, w.HANDLE, w.UINT)
    query = api("QueryInformationJobObject", w.BOOL, w.HANDLE, w.INT, ctypes.c_void_p, w.DWORD, ctypes.c_void_p)
    job = checked(create(None, None))
    process = thread = None
    assigned = False
    try:
        limits = ExtendedLimits()
        limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        checked(configure(job, 9, ctypes.byref(limits), ctypes.sizeof(limits)))
        process, thread, _, _ = _winapi.CreateProcess(args[0], subprocess.list2cmdline(args), None, None, False,
                                                      0x00000004 | 0x08000000, None, None, subprocess.STARTUPINFO())
        checked(assign(job, process))
        assigned = True
        if resume(thread) == 0xFFFFFFFF:
            raise ctypes.WinError(ctypes.get_last_error())
        stopped = threading.Event()

        def watch_parent():
            try:
                os.read(sys.stdin.fileno(), 1)
            finally:
                stopped.set()

        threading.Thread(target=watch_parent, daemon=True).start()
        while not stopped.is_set() and _winapi.WaitForSingleObject(process, 50) == 258:
            pass
    finally:
        try:
            if assigned:
                accounting = Accounting()
                checked(query(job, 1, ctypes.byref(accounting), ctypes.sizeof(accounting), None))
                if accounting.active:
                    checked(terminate(job, 0))
                    deadline = time.monotonic() + 3
                    while accounting.active:
                        checked(query(job, 1, ctypes.byref(accounting), ctypes.sizeof(accounting), None))
                        if time.monotonic() > deadline:
                            raise RuntimeError("Browser job still has active processes")
                        time.sleep(0.025)
            elif process is not None:
                _winapi.TerminateProcess(process, 1)
        finally:
            for handle in (thread, process, job):
                if handle is not None:
                    _winapi.CloseHandle(handle)


if __name__ == "__main__":
    if sys.argv[1] == "browser":
        browser(sys.argv[2:])
    else:
        try:
            sys.exit(file_response(*sys.argv[2:]))
        except (FileNotFoundError, NotADirectoryError):
            sys.exit(4)
        except PermissionError:
            sys.exit(3)
