$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Isolated Windows CI runner required'
}
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class InstallerWindow {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect rect);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
'@
$executable = (Resolve-Path 'dist/PrettyLisaVPN-Chrome-Setup.exe').Path
# This intentionally visible window exists only on the disposable CI desktop.
# Capture the actual installer, not a browser mock. Do not start installation.
$process = Start-Process -FilePath $executable -PassThru
try {
    $ready = $false
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        Start-Sleep -Milliseconds 250
        $process.Refresh()
        if ($process.HasExited) { throw 'Installer exited before showing its wizard' }
        if ($process.MainWindowHandle -ne [IntPtr]::Zero) { $ready = $true; break }
    }
    if (-not $ready) { throw 'Installer window missing' }
    [void][InstallerWindow]::SetForegroundWindow($process.MainWindowHandle)
    Start-Sleep -Milliseconds 500
    $rect = [InstallerWindow+Rect]::new()
    if (-not [InstallerWindow]::GetWindowRect($process.MainWindowHandle, [ref]$rect)) { throw 'Window bounds unavailable' }
    $bitmap = [Drawing.Bitmap]::new($rect.Right-$rect.Left, $rect.Bottom-$rect.Top)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bitmap.Size)
        New-Item -ItemType Directory -Path review -Force | Out-Null
        $bitmap.Save((Join-Path (Get-Location) 'review/installer-welcome.png'))
    } finally { $graphics.Dispose(); $bitmap.Dispose() }
} finally {
    if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force }
    $process.Dispose()
}
