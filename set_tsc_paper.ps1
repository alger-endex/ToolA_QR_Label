# Set the TSC label printer's default paper for the current Windows user.
# Usage (PowerShell, no admin needed):
#   powershell -ExecutionPolicy Bypass -File set_tsc_paper.ps1                 # 62 x 20 mm
#   powershell -ExecutionPolicy Bypass -File set_tsc_paper.ps1 -WidthMm 105 -HeightMm 25
# Backs up the current per-user settings next to this script, writes the new size
# through the printer driver (portrait), then reads it back.
param(
  [string]$Printer = 'TSC TTP-345',
  [double]$WidthMm = 62,
  [double]$HeightMm = 20
)
$ErrorActionPreference = 'Stop'

if (-not (Get-Printer -Name $Printer -ErrorAction SilentlyContinue)) {
  Write-Host "找不到印表機「$Printer」。已安裝的印表機：" -ForegroundColor Red
  Get-Printer | ForEach-Object { Write-Host "  $($_.Name)" }
  Write-Host '請用 -Printer "名稱" 指定。'
  exit 1
}

# backup
$bk = Join-Path $PSScriptRoot ("tsc_backup_" + (Get-Date -Format 'yyyyMMdd_HHmmss'))
New-Item -ItemType Directory -Force $bk | Out-Null
foreach ($k in 'DevModePerUser', 'DevModes2') {
  $p = Get-ItemProperty "HKCU:\Printers\$k" -ErrorAction SilentlyContinue
  if ($p -and $p.$Printer) { [IO.File]::WriteAllBytes((Join-Path $bk "$k.bin"), $p.$Printer) }
}
Write-Host "已備份原設定到 $bk"

Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class TscPaper {
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv")] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int DocumentProperties(IntPtr w, IntPtr h, string n, IntPtr o, IntPtr i, int m);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetPrinter(IntPtr h, int l, IntPtr p, int c);
  // DEVMODEW offsets: dmFields 72, orientation 76, paperSize 78, paperLength 80, paperWidth 82 (0.1 mm)
  public static string Read(string n) {
    IntPtr h; if (!OpenPrinter(n, out h, IntPtr.Zero)) return "open error " + Marshal.GetLastWin32Error();
    try {
      int sz = DocumentProperties(IntPtr.Zero, h, n, IntPtr.Zero, IntPtr.Zero, 0);
      IntPtr a = Marshal.AllocHGlobal(sz + 256);
      if (DocumentProperties(IntPtr.Zero, h, n, a, IntPtr.Zero, 2) != 1) return "read error";
      return (Marshal.ReadInt16(a, 82) / 10.0) + " x " + (Marshal.ReadInt16(a, 80) / 10.0) + " mm, " + (Marshal.ReadInt16(a, 76) == 1 ? "portrait" : "landscape");
    } finally { ClosePrinter(h); }
  }
  public static string Set(string n, short w, short l) {
    IntPtr h; if (!OpenPrinter(n, out h, IntPtr.Zero)) return "open error " + Marshal.GetLastWin32Error();
    try {
      int sz = DocumentProperties(IntPtr.Zero, h, n, IntPtr.Zero, IntPtr.Zero, 0);
      if (sz <= 0) return "size error";
      IntPtr a = Marshal.AllocHGlobal(sz + 256), b = Marshal.AllocHGlobal(sz + 256);
      if (DocumentProperties(IntPtr.Zero, h, n, a, IntPtr.Zero, 2) != 1) return "read error";
      Marshal.WriteInt32(a, 72, Marshal.ReadInt32(a, 72) | 1 | 2 | 4 | 8);
      Marshal.WriteInt16(a, 76, 1); Marshal.WriteInt16(a, 78, 256); Marshal.WriteInt16(a, 80, l); Marshal.WriteInt16(a, 82, w);
      if (DocumentProperties(IntPtr.Zero, h, n, b, a, 8 | 2) != 1) return "merge error";
      if (Marshal.ReadInt16(b, 82) != w || Marshal.ReadInt16(b, 80) != l) return "driver rejected the size; nothing saved";
      IntPtr p = Marshal.AllocHGlobal(IntPtr.Size); Marshal.WriteIntPtr(p, b);
      return SetPrinter(h, 9, p, 0) ? "OK" : "SetPrinter error " + Marshal.GetLastWin32Error();
    } finally { ClosePrinter(h); }
  }
}
'@

Write-Host "原本：$([TscPaper]::Read($Printer))"
$r = [TscPaper]::Set($Printer, [int16][math]::Round($WidthMm * 10), [int16][math]::Round($HeightMm * 10))
if ($r -ne 'OK') { Write-Host "設定失敗：$r" -ForegroundColor Red; exit 1 }
Write-Host "現在：$([TscPaper]::Read($Printer))" -ForegroundColor Green
Write-Host '完成。請把瀏覽器全部關掉再開，ToolA_QR_Label 勾選「頁面尺寸交給驅動程式」，看預覽正確再印。'
Write-Host '注意：之後在驅動程式「列印喜好設定」按「套用」可能會蓋掉這個設定。'
