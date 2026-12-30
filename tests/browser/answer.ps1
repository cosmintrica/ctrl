# Answers the browser's own question about a new right in the hidden browser of a test, as a person would: it presses a
# button in the window with that question. No page can do that, and no protocol of the browser. It looks at windows of
# this one process only, and there only at those that belong to another window, as every question does. Of two questions
# it answers the one in front, or with -Oldest the one behind.
param([int]$Browser, [string]$Button, [switch]$Oldest)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class Questions {
  delegate bool Each(IntPtr window, IntPtr more);
  const uint OWNER = 4;
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr more);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint which);
  public static List<IntPtr> Of(uint process) {
    var all = new List<IntPtr>();
    EnumWindows((window, more) => {
      GetWindowThreadProcessId(window, out uint its);
      if (its == process && GetWindow(window, OWNER) != IntPtr.Zero) all.Add(window);
      return true;
    }, IntPtr.Zero);
    return all;
  }
}
"@
$auto = [System.Windows.Automation.AutomationElement]
$name = [System.Windows.Automation.PropertyCondition]::new($auto::NameProperty, $Button)
$kind = [System.Windows.Automation.PropertyCondition]::new($auto::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
$both = [System.Windows.Automation.AndCondition]::new($name, $kind)
$asked = [IntPtr]::Zero
$end = [DateTime]::Now.AddSeconds(15)
while ([DateTime]::Now -lt $end) {
  $windows = [Questions]::Of($Browser) # the one in front comes first
  if ($Oldest) { $windows.Reverse() }
  if ($asked -ne [IntPtr]::Zero -and -not $windows.Contains($asked)) { exit 0 } # it is answered
  foreach ($window in $windows) {
    try {
      $found = $auto::FromHandle($window).FindFirst([System.Windows.Automation.TreeScope]::Descendants, $both)
      if (-not $found) { continue }
      # A press in the first moment does not count, because nobody can have read the question by then.
      if ($asked -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 600 }
      $asked = $window
      $found.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
      break
    } catch { continue } # it closed meanwhile
  }
  Start-Sleep -Milliseconds 200
}
exit 1
