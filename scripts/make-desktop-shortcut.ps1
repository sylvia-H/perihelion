# 在桌面建立「近日點」捷徑：以獨立視窗（無網址列、無分頁）開啟 dist/index.html，並使用專案圖示。
# 用法：先 npm run build，再在專案根目錄執行
#   powershell -ExecutionPolicy Bypass -File scripts\make-desktop-shortcut.ps1
$root = Split-Path -Parent $PSScriptRoot
$html = Join-Path $root 'dist\index.html'
$ico  = Join-Path $root 'assets\icon\perihelion.ico'
if (-not (Test-Path $html)) { Write-Error "找不到 $html，請先執行 npm run build"; exit 1 }

$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { Write-Error '找不到 Microsoft Edge'; exit 1 }

$url = ([System.Uri]$html).AbsoluteUri
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) '近日點.lnk'
$sh  = New-Object -ComObject WScript.Shell
$s   = $sh.CreateShortcut($lnk)
$s.TargetPath   = $edge
$s.Arguments    = "--app=`"$url`""
$s.IconLocation = $ico
$s.Description  = '近日點 Perihelion'
$s.Save()
Write-Host "已建立：$lnk"
