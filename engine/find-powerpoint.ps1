$ErrorActionPreference = 'Stop'

# Read both registry views so the result is independent of Office bitness.
foreach ($view in @('Registry64', 'Registry32')) {
    $registry = [Microsoft.Win32.RegistryKey]::OpenBaseKey('ClassesRoot', $view)
    try {
        $classKey = $registry.OpenSubKey('PowerPoint.Application\CLSID')
        if ($null -eq $classKey) { continue }
        try {
            $clsid = $classKey.GetValue('')
        } finally {
            $classKey.Dispose()
        }
        if ($clsid -notmatch '^\{[0-9A-Fa-f-]{36}\}$') { continue }
        $serverKey = $registry.OpenSubKey("CLSID\$clsid\LocalServer32")
        if ($null -eq $serverKey) { continue }
        try {
            $command = [Environment]::ExpandEnvironmentVariables([string]$serverKey.GetValue(''))
        } finally {
            $serverKey.Dispose()
        }
        if ($command -match '^\s*"?([^"]*?\\POWERPNT\.EXE)(?:"|\s|$)') {
            $file = $Matches[1]
            if (Test-Path -LiteralPath $file -PathType Leaf) {
                Write-Output "$clsid $file"
                exit 0
            }
        }
    } finally {
        $registry.Dispose()
    }
}
exit 1
