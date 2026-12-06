param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('workspace', 'folder', 'template', 'pptx')]
    [string]$Mode,
    [string]$InitialDir,
    [string]$Title
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms

if ($InitialDir -and (Test-Path -LiteralPath $InitialDir -PathType Container)) {
    $InitialDir = (Get-Item -LiteralPath $InitialDir).FullName
} else {
    $InitialDir = $null
}

$selected = $null
if ($Mode -eq 'folder') {
    try {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class PptStudioFolderPicker
{
    [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
    private class FileOpenDialog { }

    [ComImport, Guid("D57C7288-D4AD-4768-BE02-9D969532D960")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOpenDialog
    {
        [PreserveSig] int Show(IntPtr parent);
        // Keep inherited IFileDialog methods in native vtable order.
        void SetFileTypes(uint count, IntPtr filters);
        void SetFileTypeIndex(uint index);
        void GetFileTypeIndex(out uint index);
        void Advise(IntPtr events, out uint cookie);
        void Unadvise(uint cookie);
        void SetOptions(uint options);
        void GetOptions(out uint options);
        void SetDefaultFolder(IShellItem folder);
        void SetFolder(IShellItem folder);
        void GetFolder(out IShellItem folder);
        void GetCurrentSelection(out IShellItem selection);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetFileName(out IntPtr name);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
        void GetResult(out IShellItem result);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, out IntPtr result);
        void GetParent(out IShellItem parent);
        void GetDisplayName(uint format, out IntPtr name);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid iid, out IShellItem item);

    public static string Pick(string initialDir, string title)
    {
        const uint FOS_PICKFOLDERS = 0x20;
        const uint FOS_FORCEFILESYSTEM = 0x40;
        const uint SIGDN_FILESYSPATH = 0x80058000;
        const int Cancelled = unchecked((int)0x800704C7);
        var dialog = (IFileOpenDialog)new FileOpenDialog();
        IShellItem initial = null;
        IShellItem result = null;
        IntPtr path = IntPtr.Zero;
        try
        {
            uint options;
            dialog.GetOptions(out options);
            dialog.SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM);
            if (!String.IsNullOrEmpty(title)) dialog.SetTitle(title);
            if (!String.IsNullOrEmpty(initialDir))
            {
                var iid = typeof(IShellItem).GUID;
                SHCreateItemFromParsingName(initialDir, IntPtr.Zero, ref iid, out initial);
                dialog.SetFolder(initial);
            }
            int status = dialog.Show(IntPtr.Zero);
            if (status == Cancelled) return null;
            Marshal.ThrowExceptionForHR(status);
            dialog.GetResult(out result);
            result.GetDisplayName(SIGDN_FILESYSPATH, out path);
            return Marshal.PtrToStringUni(path);
        }
        finally
        {
            if (path != IntPtr.Zero) Marshal.FreeCoTaskMem(path);
            if (result != null) Marshal.ReleaseComObject(result);
            if (initial != null) Marshal.ReleaseComObject(initial);
            Marshal.ReleaseComObject(dialog);
        }
    }
}
'@
        $selected = [PptStudioFolderPicker]::Pick($InitialDir, $Title)
    } catch {
        $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
        try {
            if ($InitialDir) { $dialog.SelectedPath = $InitialDir }
            if ($Title) { $dialog.Description = $Title }
            if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
                $selected = $dialog.SelectedPath
            }
        } finally {
            $dialog.Dispose()
        }
    }
} else {
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    try {
        $dialog.AutoUpgradeEnabled = $true
        $dialog.CheckFileExists = $true
        $dialog.Filter = if ($Mode -eq 'workspace') {
            'Diapo PPT Studio Workspace (*.pptstudio.json)|*.pptstudio.json'
        } elseif ($Mode -eq 'template') {
            'PowerPoint templates and presentations (*.pptx;*.potx)|*.pptx;*.potx'
        } else {
            'PowerPoint presentations (*.pptx)|*.pptx'
        }
        if ($InitialDir) { $dialog.InitialDirectory = $InitialDir }
        if ($Title) { $dialog.Title = $Title }
        if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
            $selected = $dialog.FileName
        }
    } finally {
        $dialog.Dispose()
    }
}

[Console]::WriteLine((@{ canceled = ($null -eq $selected); path = $selected } | ConvertTo-Json -Compress))
