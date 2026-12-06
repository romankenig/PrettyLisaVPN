param([string]$ExtensionId)
$ErrorActionPreference = 'Stop'
if (-not $ExtensionId) {
    $extensionManifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\manifest.json') -Raw | ConvertFrom-Json
    $digest = [Security.Cryptography.SHA256]::Create()
    try { $keyHash = $digest.ComputeHash([Convert]::FromBase64String($extensionManifest.key)) }
    finally { $digest.Dispose() }
    $ExtensionId = -join ($keyHash[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
}
if ($ExtensionId -cnotmatch '^[a-p]{32}$') { throw 'Invalid Chrome extension ID' }
# Register official unpacked and Chrome Web Store identities with the same host.
$officialKeys = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'extension-keys.json') -Raw | ConvertFrom-Json
$officialOrigins = foreach ($channel in @('test', 'production', 'store')) {
    $digest = [Security.Cryptography.SHA256]::Create()
    try { $hash = $digest.ComputeHash([Convert]::FromBase64String($officialKeys.$channel)) }
    finally { $digest.Dispose() }
    $id = -join ($hash[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
    "chrome-extension://$id/"
}
$target = Join-Path $env:LOCALAPPDATA 'PrettyLisaVPN\ChromeBridge'
$binary = Join-Path $PSScriptRoot 'bridge.tar.xz'
if (-not (Test-Path -LiteralPath $binary -PathType Leaf)) { throw 'Bridge executable is missing' }
New-Item -ItemType Directory -Path $target -Force | Out-Null
$manifestPath = Join-Path $target 'native-host.json'
$origins = @("chrome-extension://$ExtensionId/") + @($officialOrigins)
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
        $unpack = Join-Path $target ([Guid]::NewGuid().ToString())
        New-Item -ItemType Directory -Path $unpack | Out-Null
        try {
            $members = @(& tar.exe -tf $binary)
            if ($LASTEXITCODE -ne 0 -or $members.Count -ne 1 -or $members[0] -cne 'PrettyLisaVPN-ChromeBridge.exe') { throw 'Invalid bridge archive' }
            & tar.exe -xf $binary -C $unpack
            if ($LASTEXITCODE -ne 0) { throw 'Bridge extraction failed' }
            $expanded = Join-Path $unpack 'PrettyLisaVPN-ChromeBridge.exe'
            if ((Get-Item -LiteralPath $expanded).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid bridge file' }
            Move-Item -LiteralPath $expanded -Destination $temporary
        } finally {
            # This newly created directory is inside the verified install target.
            $resolvedUnpack = [IO.Path]::GetFullPath($unpack)
            $resolvedTarget = [IO.Path]::GetFullPath($target).TrimEnd('\') + '\'
            if (-not $resolvedUnpack.StartsWith($resolvedTarget, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid extraction directory' }
            if (Test-Path -LiteralPath $resolvedUnpack) { Remove-Item -LiteralPath $resolvedUnpack -Recurse -Force }
        }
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
Write-Output 'PrettyLisaVPN Chrome Bridge installed. Reload the extension.'
