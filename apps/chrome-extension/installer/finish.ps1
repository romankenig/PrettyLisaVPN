param([Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Clipboard]::SetText($Destination)
# The user selected Open Chrome on the finish page; this is an interactive window.
Start-Process 'chrome.exe' -ArgumentList 'chrome://extensions/' -WindowStyle Normal
