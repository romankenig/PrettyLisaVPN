param([int]$AppProcessId, [string]$Destination)
$ErrorActionPreference = 'Stop'
# Isolated GitHub Windows runner only. Never automate the owner's desktop.
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'CI-only native export acceptance' }
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class ExportDialog {
    public delegate bool EnumProc(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint process);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder text, int size);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll", EntryPoint="SendMessageW", CharSet=CharSet.Unicode)] static extern IntPtr ReadMessage(IntPtr hwnd, uint message, IntPtr count, StringBuilder text);
    [DllImport("user32.dll", EntryPoint="SendMessageW", CharSet=CharSet.Unicode)] static extern IntPtr SetMessage(IntPtr hwnd, uint message, IntPtr count, string text);
    [DllImport("user32.dll", EntryPoint="SendMessageW")] static extern IntPtr SendMessage(IntPtr hwnd, uint message, IntPtr w, IntPtr l);
    public static string Text(IntPtr hwnd) {
        var text = new StringBuilder(4096);
        ReadMessage(hwnd, 0x000D, new IntPtr(text.Capacity), text);
        return text.ToString();
    }
    static string Class(IntPtr hwnd) {
        var text = new StringBuilder(256);
        GetClassName(hwnd, text, text.Capacity);
        return text.ToString();
    }
    public static IntPtr Field, Save;
    public static string Evidence = "";
    public static bool Find(uint process) {
        Field = Save = IntPtr.Zero;
        var evidence = new StringBuilder();
        EnumWindows((dialog, data) => {
            uint pid;
            GetWindowThreadProcessId(dialog, out pid);
            if (pid != process || Class(dialog) != "#32770") return true;
            evidence.AppendLine("Dialog: " + Text(dialog));
            IntPtr field = IntPtr.Zero, save = IntPtr.Zero;
            EnumChildWindows(dialog, (child, unused) => {
                var kind = Class(child);
                var value = Text(child);
                evidence.AppendLine(kind + " id=" + GetDlgCtrlID(child) + " text=" + value);
                if (kind == "Edit" && value.StartsWith("PrettyLisaVPN-diagnostics", StringComparison.Ordinal)) field = child;
                if (kind == "Button" && GetDlgCtrlID(child) == 1) save = child;
                return true;
            }, IntPtr.Zero);
            if (field == IntPtr.Zero || save == IntPtr.Zero) return true;
            Field = field; Save = save;
            return false;
        }, IntPtr.Zero);
        Evidence = evidence.ToString();
        return Field != IntPtr.Zero && Save != IntPtr.Zero;
    }
    public static void Complete(string destination) {
        // Shell's editable combo maintains its own filename model. WM_SETTEXT
        // changes the Edit display without the user edit notifications it needs.
        SendMessage(Field, 0x00B1, IntPtr.Zero, new IntPtr(-1)); // EM_SETSEL: all
        foreach (char character in destination)
            SendMessage(Field, 0x0102, new IntPtr(character), IntPtr.Zero); // WM_CHAR
        if (Text(Field) != destination)
            throw new Exception("Native filename could not be entered");
        SendMessage(Save, 0x00F5, IntPtr.Zero, IntPtr.Zero);
    }
}
"@
$found = $false
for ($attempt = 0; $attempt -lt 50; $attempt++) {
    if ([ExportDialog]::Find($AppProcessId)) { $found = $true; break }
    Start-Sleep -Milliseconds 100
}
if (!$found) {
    # All content here belongs to the synthetic CI application and native Save As.
    Write-Output ([ExportDialog]::Evidence)
    throw 'Native export dialog controls not found'
}
[ExportDialog]::Complete($Destination)
for ($attempt = 0; $attempt -lt 50; $attempt++) {
    if (Test-Path -LiteralPath $Destination) { return }
    Start-Sleep -Milliseconds 100
}
throw 'Native export did not write the selected file'
