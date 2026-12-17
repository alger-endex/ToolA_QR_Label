@echo off
rem ToolA_QR_Label: one-time setup of the TSC label printer on this PC
rem (paper 62 x 20 mm, gap calibration, default printer, desktop shortcut "QR")
rem Double-click it. Extra options are passed on, e.g.  -Printer "TSC TTP-345 (2)"  -WidthMm 105 -HeightMm 25
setlocal
set "PS1=%~dp0setup_label_printer.ps1"
if exist "%PS1%" goto run
echo Downloading setup script ...
set "PS1=%TEMP%\setup_label_printer.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest -UseBasicParsing 'https://alger-endex.github.io/ToolA_QR_Label/setup_label_printer.ps1' -OutFile $env:TEMP\setup_label_printer.ps1"
if not exist "%PS1%" (
  echo.
  echo Download failed. Put setup_label_printer.ps1 in the same folder as this file and run it again.
  pause
  exit /b 1
)
:run
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%" %*
echo.
pause
