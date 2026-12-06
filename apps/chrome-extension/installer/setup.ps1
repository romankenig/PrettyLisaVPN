param([switch]$NoOpen)
$ErrorActionPreference = 'Stop'
# All components are prepared before Chrome loads the extension. Updating this
# stable directory preserves Chrome storage; the bridge preserves reinstall ID.
$identity = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'build-identity.json') -Raw | ConvertFrom-Json
$environment = switch ($identity.backend) {
    'https://api.test.prettylisavpn.com' { 'Test' }
    'https://api.prettylisavpn.com' { 'Production' }
    default { throw 'Unknown PrettyLisaVPN build environment' }
}
$destination = Join-Path $env:LOCALAPPDATA "PrettyLisaVPN\ChromeExtension\$environment"
$source = [IO.Path]::GetFullPath($PSScriptRoot)
$destination = [IO.Path]::GetFullPath($destination)
if ($source -eq $destination) { throw 'Run setup from the downloaded archive, not the installed directory.' }
# Install/validate the shared host before changing an existing extension.
& (Join-Path $source 'native\install.ps1')
if (-not $?) { throw 'Connection component installation failed' }
New-Item -ItemType Directory -Path $destination -Force | Out-Null
# Keep the native payload outside the directory loaded into Chrome. No browser
# profile/database/preferences are read or edited by this installer.
foreach ($item in Get-ChildItem -LiteralPath $source) {
    if ($item.Name -in @('native', 'install.cmd', 'setup.ps1', 'finish.ps1', 'managed-source.tar.gz', 'PrettyLisaVPN-Chrome-Setup.exe', 'installer-identity.json')) { continue }
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected package link' }
    Copy-Item -LiteralPath $item.FullName -Destination $destination -Recurse -Force
}
Write-Output "PrettyLisaVPN installed: $destination"
if (-not $NoOpen) {
    Add-Type -AssemblyName System.Windows.Forms
    [Windows.Forms.Clipboard]::SetText($destination)
    [void][Windows.Forms.MessageBox]::Show(
        "PrettyLisaVPN is ready. In Chrome, enable Developer mode, choose Load unpacked and paste the copied folder path. For an update, click Reload on the existing PrettyLisaVPN extension; do not remove it. Chrome requires this confirmation for unpacked extensions.",
        'PrettyLisaVPN', 'OK', 'Information')
    Start-Process 'chrome.exe' -ArgumentList 'chrome://extensions/' -WindowStyle Hidden
}
