param([int]$AppProcessId, [string]$Destination)
$ErrorActionPreference = 'Stop'
# Isolated GitHub Windows runner only. Never automate the owner's desktop.
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'CI-only native export acceptance' }
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$condition = [System.Windows.Automation.AndCondition]::new(
    [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty, $AppProcessId),
    [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ClassNameProperty, '#32770')
)
$dialog = $null
for ($attempt = 0; $attempt -lt 50; $attempt++) {
    # Owned modal windows can be children of the app in the UI Automation tree.
    $dialog = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
    if ($dialog) { break }
    Start-Sleep -Milliseconds 100
}
if (!$dialog) {
    $windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children,
        [System.Windows.Automation.Condition]::TrueCondition)
    foreach ($window in $windows) {
        Write-Output ("UIA window pid={0} class={1}" -f $window.Current.ProcessId, $window.Current.ClassName)
    }
    throw "Native Save As dialog not found for process $AppProcessId"
}
$filename = $null
for ($attempt = 0; $attempt -lt 50; $attempt++) {
    # Windows exposes this as Edit or editable ComboBox, with varying IDs.
    # The app supplies a unique default value; wait for its provider to initialize.
    $fields = $dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants,
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::IsValuePatternAvailableProperty, $true))
    foreach ($field in $fields) {
        $pattern = $field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
        if (!$pattern.Current.IsReadOnly -and $pattern.Current.Value -match '^PrettyLisaVPN-diagnostics(\.json)?$') {
            $filename = $field
            break
        }
    }
    if ($filename) { break }
    Start-Sleep -Milliseconds 100
}
if (!$filename) { throw 'Native filename field not found' }
$value = $filename.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
$value.SetValue($Destination)
$save = $dialog.FindFirst([System.Windows.Automation.TreeScope]::Descendants,
    [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::AutomationIdProperty, '1'))
if (!$save) { throw 'Native Save button not found' }
$invoke = $save.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
$invoke.Invoke()
for ($attempt = 0; $attempt -lt 50; $attempt++) {
    if (Test-Path -LiteralPath $Destination) { return }
    Start-Sleep -Milliseconds 100
}
throw 'Native export did not write the selected file'
