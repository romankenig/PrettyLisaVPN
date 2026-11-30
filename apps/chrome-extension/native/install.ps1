param([string]$ExtensionId)
$ErrorActionPreference = 'Stop'
if (-not $ExtensionId) { $ExtensionId = Read-Host 'Paste the PrettyLisaVPN extension ID from Connection methods' }
if ($ExtensionId -cnotmatch '^[a-p]{32}$') { throw 'Invalid Chrome extension ID' }
$target = Join-Path $env:LOCALAPPDATA 'PrettyLisaVPN\ChromeBridge'
$binary = Join-Path $PSScriptRoot 'PrettyLisaVPN-ChromeBridge.exe'
if (-not (Test-Path -LiteralPath $binary -PathType Leaf)) { throw 'Bridge executable is missing' }
New-Item -ItemType Directory -Path $target -Force | Out-Null
$manifestPath = Join-Path $target 'native-host.json'
$origins = @("chrome-extension://$ExtensionId/")
if (Test-Path -LiteralPath $manifestPath) {
    $previous = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    $origins += @($previous.allowed_origins | Where-Object { $_ -cmatch '^chrome-extension://[a-p]{32}/$' })
}
function Get-BridgeHash([string]$FilePath) {
    $stream = [IO.File]::OpenRead($FilePath)
    $digest = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($digest.ComputeHash($stream)) }
    finally { $stream.Dispose(); $digest.Dispose() }
}
$installedBinary = Join-Path $target 'PrettyLisaVPN-ChromeBridge.exe'
if (-not (Test-Path -LiteralPath $installedBinary) -or (Get-BridgeHash $binary) -ne (Get-BridgeHash $installedBinary)) {
    try { Copy-Item -LiteralPath $binary -Destination $installedBinary -Force }
    catch { throw 'Close Chrome before upgrading PrettyLisaVPN Chrome Bridge, then run this installer again.' }
}
$manifest = @{
    name = 'com.prettylisavpn.chrome'
    description = 'PrettyLisaVPN browser-only encrypted proxy'
    path = (Join-Path $target 'PrettyLisaVPN-ChromeBridge.exe')
    type = 'stdio'
    allowed_origins = @($origins | Sort-Object -Unique)
}
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 4), [Text.UTF8Encoding]::new($false))
$registry = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.prettylisavpn.chrome'
New-Item -Path $registry -Force | Out-Null
Set-Item -Path $registry -Value $manifestPath
Write-Output 'PrettyLisaVPN Chrome Bridge installed. Reload the extension and choose a connection method.'
