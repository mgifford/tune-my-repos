# Turns on a Windows contrast theme, then prints True or False for whether it is on.
# Used by real-contrast.cjs on a throwaway machine.
param([string]$Theme = 'High Contrast Black')
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ContrastTheme {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct HIGHCONTRAST { public int cbSize; public int dwFlags; public string lpszDefaultScheme; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool SystemParametersInfo(int action, int size, ref HIGHCONTRAST value, int update);
  public static void TurnOn(string theme) {
    var value = new HIGHCONTRAST { dwFlags = 1, lpszDefaultScheme = theme };
    value.cbSize = Marshal.SizeOf(typeof(HIGHCONTRAST));
    // 0x43 is SPI_SETHIGHCONTRAST. 3 saves the setting and tells open programs.
    if (!SystemParametersInfo(0x43, value.cbSize, ref value, 3)) {
      throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    }
  }
}
'@
[ContrastTheme]::TurnOn($Theme)
Start-Sleep -Seconds 5
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SystemInformation]::HighContrast
