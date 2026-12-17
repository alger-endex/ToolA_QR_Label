# ToolA_QR_Label: one-time setup of the TSC label printer on this PC (run via 設定標籤機.bat).
#   1. driver default paper for the current Windows user (62 x 20 mm portrait)
#   2. gap calibration (TSPL GAPDETECT sent over USB)
#   3. TSC as the default printer
#   4. desktop shortcut "QR 標籤" (Edge app window on the GitHub Pages site)
# No admin rights needed. Backs up the old paper setting next to this script (or in %TEMP%).
param(
  [string]$Printer = '',
  [double]$WidthMm = 62,
  [double]$HeightMm = 20,
  [string]$Url = 'https://alger-endex.github.io/ToolA_QR_Label/',
  [string]$Desktop = '',          # override for testing
  [switch]$NoCalibrate,
  [switch]$NoShortcut,
  [switch]$NoDefault
)
$ErrorActionPreference = 'Stop'
$results = [ordered]@{}
function Say($t, $c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Step($n, $t) { Write-Host ''; Write-Host "[$n] $t" -ForegroundColor Cyan }

Write-Host '==============================================' -ForegroundColor Cyan
Write-Host '  QR 標籤：設定標籤機（每台電腦做一次）' -ForegroundColor Cyan
Write-Host '==============================================' -ForegroundColor Cyan

# ---------- find the printer ----------
Step 1 '找印表機'
$all = @(Get-Printer | Select-Object -ExpandProperty Name)
if (-not $Printer) {
  $Printer = ($all | Where-Object { $_ -eq 'TSC TTP-345' } | Select-Object -First 1)
  if (-not $Printer) { $Printer = ($all | Where-Object { $_ -match 'TTP-?345' } | Select-Object -First 1) }
  if (-not $Printer) { $Printer = ($all | Where-Object { $_ -match '^TSC' } | Select-Object -First 1) }
}
if (-not $Printer -or $all -notcontains $Printer) {
  Say '找不到 TSC 標籤機。請先安裝 TSC 驅動程式，並接上 USB。' Red
  Say '目前已安裝的印表機：'; $all | ForEach-Object { Say "  $_" }
  Say '如果名稱不一樣，請用：設定標籤機.bat -Printer "印表機名稱"'
  exit 1
}
Say "使用：$Printer" Green

# ---------- 1. paper size ----------
Step 2 "設定紙張 $WidthMm x $HeightMm mm（直向）"
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Threading; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public class TscSetup {
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv")] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int DocumentProperties(IntPtr w, IntPtr h, string n, IntPtr o, IntPtr i, int m);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetPrinter(IntPtr h, int l, IntPtr p, int c);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr p, uint c, uint f, IntPtr t);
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
  // raw USB to the printer (TSPL); returns the reply bytes as hex, "" if none, or "ERR ..."
  public static string Usb(string path, byte[] cmd, int waitMs) {
    var h = CreateFile(path, 0xC0000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
    if (h.IsInvalid) return "ERR open " + Marshal.GetLastWin32Error();
    using (var fs = new FileStream(h, FileAccess.ReadWrite, 1, true)) {
      var w = fs.WriteAsync(cmd, 0, cmd.Length); if (!w.Wait(3000)) return "ERR write timeout";
      if (waitMs <= 0) return "";
      var buf = new byte[64]; var cts = new CancellationTokenSource();
      var deadline = DateTime.Now.AddMilliseconds(waitMs);
      while (DateTime.Now < deadline) {
        var r = fs.ReadAsync(buf, 0, buf.Length, cts.Token);
        if (!r.Wait(1500)) { cts.Cancel(); break; }
        if (r.Result > 0) return BitConverter.ToString(buf, 0, r.Result);
        Thread.Sleep(150);
      }
      return "";
    }
  }
}
'@
$bkRoot = if ($PSScriptRoot -and (Test-Path $PSScriptRoot) -and -not ($PSScriptRoot -like "$env:TEMP*")) { $PSScriptRoot } else { $env:TEMP }
$bk = Join-Path $bkRoot ("tsc_backup_" + (Get-Date -Format 'yyyyMMdd_HHmmss'))
New-Item -ItemType Directory -Force $bk | Out-Null
foreach ($k in 'DevModePerUser', 'DevModes2') {
  $p = Get-ItemProperty "HKCU:\Printers\$k" -ErrorAction SilentlyContinue
  if ($p -and $p.$Printer) { [IO.File]::WriteAllBytes((Join-Path $bk "$k.bin"), $p.$Printer) }
}
Say "原本：$([TscSetup]::Read($Printer))（已備份到 $bk）"
$r = [TscSetup]::Set($Printer, [int16][math]::Round($WidthMm * 10), [int16][math]::Round($HeightMm * 10))
$now = [TscSetup]::Read($Printer)
$want = "$WidthMm x $HeightMm mm, portrait"
if ($r -eq 'OK' -and $now -eq $want) { Say "現在：$now" Green; $results['紙張'] = 'OK' }
else { Say "紙張設定失敗：$r（現在：$now）" Red; $results['紙張'] = '失敗' }

# ---------- 2. gap calibration ----------
Step 3 '間隙校正（印表機會自己走幾張紙）'
if ($NoCalibrate) { Say '略過'; $results['間隙校正'] = '略過' }
else {
  $dev = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match '^USB\\VID_1203&PID_[0-9A-F]{4}\\' } | Select-Object -First 1
  if (-not $dev) {
    Say '找不到 USB 連線的 TSC 印表機（沒接上、沒開機，或用網路連線）。' Yellow
    Say '請手動校正：關電源，按住 FEED 再開機，紅燈閃 5 下時放開。' Yellow
    $results['間隙校正'] = '未執行（請手動）'
  } else {
    $path = '\\?\' + ($dev.InstanceId.ToLower() -replace '\\', '#') + '#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}'
    $st = [TscSetup]::Usb($path, [byte[]](0x1B, 0x21, 0x3F), 3000)
    # 0x20 = still printing: wait up to 60 s for it to finish
    for ($i = 0; $i -lt 30 -and $st -eq '20'; $i++) {
      if ($i -eq 0) { Say '印表機正在列印，等它印完…' }
      Start-Sleep -Seconds 2
      $st = [TscSetup]::Usb($path, [byte[]](0x1B, 0x21, 0x3F), 3000)
    }
    if ($st -like 'ERR*' -or $st -eq '') {
      Say "無法和印表機通訊（$st）。請手動校正：關電源，按住 FEED 再開機，紅燈閃 5 下時放開。" Yellow
      $results['間隙校正'] = '未執行（請手動）'
    } elseif ($st -ne '00') {
      $why = @{ '01' = '上蓋沒關'; '02' = '卡紙'; '04' = '沒紙'; '08' = '沒碳帶'; '10' = '暫停中'; '20' = '還在列印' }[$st]
      Say "印表機目前不是待機狀態（狀態碼 $st $why），請排除後再執行一次。" Red
      $results['間隙校正'] = "失敗（狀態碼 $st）"
    } else {
      $cmd = "GAPDETECT`r`n"   # auto-detects label length and gap, stored in the printer
      [void][TscSetup]::Usb($path, [Text.Encoding]::ASCII.GetBytes($cmd), 0)
      Say '校正中，請稍候…'
      $st2 = ''
      for ($i = 0; $i -lt 10; $i++) {
        Start-Sleep -Seconds 2
        $st2 = [TscSetup]::Usb($path, [byte[]](0x1B, 0x21, 0x3F), 3000)
        if ($st2 -eq '00') { break }
      }
      if ($st2 -eq '00') { Say '校正完成。' Green; $results['間隙校正'] = 'OK' }
      else { Say "校正後狀態碼 $st2。請手動校正：關電源，按住 FEED 再開機，紅燈閃 5 下時放開。" Red; $results['間隙校正'] = "失敗（狀態碼 $st2）" }
    }
  }
}

# ---------- 3. default printer ----------
Step 4 '設成預設印表機'
if ($NoDefault) { Say '略過'; $results['預設印表機'] = '略過' }
else {
  try {
    # keep Windows from switching the default printer back on its own
    Set-ItemProperty 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Windows' -Name LegacyDefaultPrinterMode -Value 1 -Type DWord
    (New-Object -ComObject WScript.Network).SetDefaultPrinter($Printer)
    Say "預設印表機：$Printer" Green; $results['預設印表機'] = 'OK'
  } catch { Say "設定預設印表機失敗：$($_.Exception.Message)" Red; $results['預設印表機'] = '失敗' }
}

# ---------- 4. desktop shortcut ----------
Step 5 '建立桌面捷徑「QR 標籤」'
if ($NoShortcut) { Say '略過'; $results['桌面捷徑'] = '略過' }
else {
  $browser = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") |
    Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
  $dir = if ($Desktop) { $Desktop } else { [Environment]::GetFolderPath('Desktop') }
  if (-not $browser) { Say '找不到 Edge 或 Chrome，無法建立捷徑。' Red; $results['桌面捷徑'] = '失敗' }
  else {
    $lnk = Join-Path $dir 'QR 標籤.lnk'
    $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
    $s.TargetPath = $browser
    $s.Arguments = "--app=$Url"
    $s.IconLocation = "$browser,0"
    $s.Description = 'QR 標籤產生（ToolA_QR_Label）'
    $s.Save()
    Say "已建立：$lnk" Green; $results['桌面捷徑'] = 'OK'
  }
}

# ---------- summary ----------
Write-Host ''
Write-Host '================ 結果 ================' -ForegroundColor Cyan
foreach ($k in $results.Keys) { $v = $results[$k]; Write-Host ("  {0}：{1}" -f $k, $v) -ForegroundColor $(if ($v -eq 'OK') { 'Green' } elseif ($v -eq '略過') { 'Gray' } else { 'Yellow' }) }
Write-Host ''
if ($results['紙張'] -eq 'OK') {
  Say '接下來：把瀏覽器全部關掉，雙擊桌面「QR 標籤」。第一次開啟時，在「標籤範本」選內建範本按「載入」，' White
  Say '列印時先看預覽：細長橫條、兩張剛好填滿再印。不要在驅動程式的「列印喜好設定」按「套用」。' White
  exit 0
}
exit 1
