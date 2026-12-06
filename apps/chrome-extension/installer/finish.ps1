param([Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Clipboard]::SetText($Destination)
Start-Process 'chrome.exe' -ArgumentList 'chrome://extensions/' -WindowStyle Hidden
