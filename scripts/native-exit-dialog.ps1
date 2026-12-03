param(
  [Parameter(Mandatory = $true)][int]$AppProcessId,
  [ValidateSet('request','request-twice','cancel','dismiss','exit','state','owned-shells')][string]$Action = 'request',
  [string]$ButtonName = ''
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class ClxQuitDialogProbe {
  public delegate bool EnumProc(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc callback, IntPtr data);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr window, StringBuilder value, int count);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr wparam, IntPtr lparam);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr data);
  [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr window);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
  [DllImport("kernel32.dll", SetLastError=true)] private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint processId);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern bool Process32FirstW(IntPtr snapshot, ref ProcessEntry entry);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern bool Process32NextW(IntPtr snapshot, ref ProcessEntry entry);
  [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  private struct ProcessEntry {
    public uint Size, Usage, Process;
    public UIntPtr DefaultHeap;
    public uint Module, Threads, Parent;
    public int Priority;
    public uint Flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string Name;
  }
  public static uint[] OwnedShells(uint appProcessId) {
    var snapshot = CreateToolhelp32Snapshot(2, 0);
    if (snapshot == new IntPtr(-1)) throw new Win32Exception(Marshal.GetLastWin32Error());
    var children = new Dictionary<uint, List<ProcessEntry>>();
    try {
      var entry = new ProcessEntry { Size = (uint)Marshal.SizeOf(typeof(ProcessEntry)) };
      if (!Process32FirstW(snapshot, ref entry)) throw new Win32Exception(Marshal.GetLastWin32Error());
      do {
        List<ProcessEntry> siblings;
        if (!children.TryGetValue(entry.Parent, out siblings)) {
          siblings = new List<ProcessEntry>();
          children.Add(entry.Parent, siblings);
        }
        siblings.Add(entry);
      } while (Process32NextW(snapshot, ref entry));
    } finally { CloseHandle(snapshot); }
    var shellNames = new HashSet<string>(new[] { "cmd.exe", "powershell.exe", "pwsh.exe", "bash.exe" }, StringComparer.OrdinalIgnoreCase);
    var visited = new HashSet<uint> { appProcessId };
    var pending = new Queue<uint>();
    var shells = new List<uint>();
    pending.Enqueue(appProcessId);
    while (pending.Count > 0) {
      List<ProcessEntry> descendants;
      if (!children.TryGetValue(pending.Dequeue(), out descendants)) continue;
      foreach (var child in descendants) {
        if (!visited.Add(child.Process)) continue;
        if (shellNames.Contains(child.Name)) shells.Add(child.Process);
        pending.Enqueue(child.Process);
      }
    }
    return shells.ToArray();
  }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  public class ButtonInfo { public int Id; public string Name; }
  public static ButtonInfo[] Buttons(IntPtr dialog) {
    var found = new List<ButtonInfo>();
    EnumChildWindows(dialog, (window, data) => {
      var name = new StringBuilder(256); GetClassName(window, name, name.Capacity);
      int id = GetDlgCtrlID(window);
      if (name.ToString() == "Button" || (id >= 1000 && id <= 1008)) {
        var text = new StringBuilder(256); GetWindowText(window, text, text.Capacity);
        found.Add(new ButtonInfo { Id=id, Name=text.ToString().Replace("&", "") });
      }
      return true;
    }, IntPtr.Zero);
    return found.ToArray();
  }
  public static IntPtr[] Dialogs(int processId) {
    var found = new List<IntPtr>();
    EnumWindows((window, data) => {
      uint process; GetWindowThreadProcessId(window, out process);
      var name = new StringBuilder(256); GetClassName(window, name, name.Capacity);
      if (process == processId && IsWindowVisible(window) && name.ToString() == "#32770") found.Add(window);
      return true;
    }, IntPtr.Zero);
    return found.ToArray();
  }
}
'@
if ($Action -eq 'owned-shells') {
  [ordered]@{ Pids = @([ClxQuitDialogProbe]::OwnedShells($AppProcessId)) } | ConvertTo-Json -Compress
  exit 0
}
if ($Action -eq 'request' -or $Action -eq 'request-twice') {
  $app = Get-Process -Id $AppProcessId -ErrorAction Stop
  [void][ClxQuitDialogProbe]::PostMessage($app.MainWindowHandle, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
  if ($Action -eq 'request-twice') { [void][ClxQuitDialogProbe]::PostMessage($app.MainWindowHandle, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
}
$deadline = [DateTime]::UtcNow.AddSeconds(8)
$dialogs = @()
if ($Action -eq 'state') {
  $dialogs = [ClxQuitDialogProbe]::Dialogs($AppProcessId)
  [ordered]@{DialogCount=$dialogs.Count} | ConvertTo-Json -Compress
  exit 0
}
do {
  $dialogs = [ClxQuitDialogProbe]::Dialogs($AppProcessId)
  if ($dialogs.Count) { break }
  Start-Sleep -Milliseconds 80
} while ([DateTime]::UtcNow -lt $deadline)
if (-not $dialogs.Count) { throw 'No native quit dialog for the test process.' }
$condition = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
$buttonDeadline = [DateTime]::UtcNow.AddSeconds(1)
do {
  $element = [System.Windows.Automation.AutomationElement]::FromHandle($dialogs[0])
  $buttons = $element.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
  if ($buttons.Count -ge 2) { break }
  Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $buttonDeadline)
$names = @(for ($index = 0; $index -lt $buttons.Count; $index++) { $buttons.Item($index).Current.Name })
$nativeButtons = [ClxQuitDialogProbe]::Buttons($dialogs[0])
if (-not $names.Count) { $names = @($nativeButtons | ForEach-Object { $_.Name }) }
$result = [ordered]@{ Title=$element.Current.Name; Buttons=$names; DialogCount=$dialogs.Count; Action=$Action }
if ($Action -eq 'request' -or $Action -eq 'request-twice') {
  Add-Type -AssemblyName System.Drawing
  $rect = [ClxQuitDialogProbe+Rect]::new()
  [void][ClxQuitDialogProbe]::GetWindowRect($dialogs[0], [ref]$rect)
  $bitmap = [System.Drawing.Bitmap]::new($rect.Right-$rect.Left, $rect.Bottom-$rect.Top)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $dc = $graphics.GetHdc()
    try { [void][ClxQuitDialogProbe]::PrintWindow($dialogs[0], $dc, 2) } finally { $graphics.ReleaseHdc($dc) }
    $capturePath = Join-Path (Get-Location) ('.temp/native-exit-' + $AppProcessId + '-' + [DateTime]::UtcNow.Ticks + '.png')
    $bitmap.Save($capturePath, [System.Drawing.Imaging.ImageFormat]::Png)
    $result.CapturePath = $capturePath
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
}
if ($Action -eq 'dismiss') {
  [void][ClxQuitDialogProbe]::PostMessage($dialogs[0], 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
} elseif ($Action -eq 'cancel' -or $Action -eq 'exit') {
  $nativeButton = @($nativeButtons | Where-Object { $_.Name -eq $ButtonName }) | Select-Object -First 1
  # rfd's Windows backend uses 1000/1001 for custom OK/Cancel.
  # TDM_CLICK_BUTTON is WM_USER + 102; drive the real native dialog, not IPC.
  $buttonId = if ($nativeButton -and $nativeButton.Id -gt 0) { $nativeButton.Id } elseif ($Action -eq 'exit') { 1000 } else { 1001 }
  $result.Posted = [ClxQuitDialogProbe]::PostMessage($dialogs[0], 0x466, [IntPtr]$buttonId, [IntPtr]::Zero)
  $result.Win32ButtonId = $buttonId
}
$result | ConvertTo-Json -Compress -Depth 3
