param([string]$ExtensionId)
$ErrorActionPreference = 'Stop'
if (-not $ExtensionId) { $ExtensionId = Read-Host 'Paste the PrettyLisaVPN extension ID from Connection methods' }
if ($ExtensionId -cnotmatch '^[a-p]{32}$') { throw 'Invalid Chrome extension ID' }
$target = Join-Path $env:LOCALAPPDATA 'PrettyLisaVPN\ChromeBridge'
$binary = Join-Path $PSScriptRoot 'PrettyLisaVPN-ChromeBridge.exe.gz'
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
$identity = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'build-identity.json') -Raw | ConvertFrom-Json
$expectedHash = $identity.sha256.ToUpperInvariant()
$installedHash = if (Test-Path -LiteralPath $installedBinary) { (Get-BridgeHash $installedBinary).Replace('-', '') } else { '' }
if ($installedHash -ne $expectedHash) {
    $temporary = Join-Path $target ([Guid]::NewGuid().ToString() + '.tmp')
    try {
        $inputStream = [IO.File]::OpenRead($binary)
        $gzip = [IO.Compression.GZipStream]::new($inputStream, [IO.Compression.CompressionMode]::Decompress)
        $outputStream = [IO.File]::Create($temporary)
        try { $gzip.CopyTo($outputStream) }
        finally { $outputStream.Dispose(); $gzip.Dispose(); $inputStream.Dispose() }
        if ((Get-BridgeHash $temporary).Replace('-', '') -ne $expectedHash -or (Get-Item -LiteralPath $temporary).Length -ne $identity.bytes) { throw 'Bridge integrity check failed' }
        try { Move-Item -LiteralPath $temporary -Destination $installedBinary -Force }
        catch { throw 'Close Chrome before upgrading PrettyLisaVPN Chrome Bridge, then run this installer again.' }
    } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary } }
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
