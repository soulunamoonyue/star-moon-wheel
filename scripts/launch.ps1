$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = '星月转盘 Star-Moon Wheel'

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

$WebUrl = 'http://127.0.0.1:5174'
$HealthUrl = 'http://127.0.0.1:3720/api/health'

function Test-UrlReady([string]$Url) {
  try {
    $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500)
  } catch {
    return $false
  }
}

Write-Host ''
Write-Host '  ============================================' -ForegroundColor Cyan
Write-Host '      星月转盘 (Star-Moon Wheel) 启动器' -ForegroundColor Yellow
Write-Host '  ============================================' -ForegroundColor Cyan
Write-Host ''

if ((Test-UrlReady $HealthUrl) -and (Test-UrlReady $WebUrl)) {
  Write-Host '  [提示] 检测到服务已在运行，正在为你打开游戏页面...' -ForegroundColor Green
  Start-Process $WebUrl
  Start-Sleep -Seconds 2
  exit 0
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '  [错误] 未检测到 Node.js，请先安装 Node.js (>= 22)。' -ForegroundColor Red
  Read-Host '按回车键退出'
  exit 1
}

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Write-Host '  [错误] 未检测到 pnpm，可运行: npm install -g pnpm' -ForegroundColor Red
  Read-Host '按回车键退出'
  exit 1
}

if (-not (Test-Path (Join-Path $RootDir 'node_modules'))) {
  Write-Host '  [首次启动] 正在安装依赖 (pnpm install)...' -ForegroundColor Yellow
  pnpm install
  if ($LASTEXITCODE -ne 0) {
    Write-Host '  [错误] pnpm install 失败。' -ForegroundColor Red
    Read-Host '按回车键退出'
    exit 1
  }
}

Write-Host '  [启动中] 正在拉起服务端 (3720) 与前端界面 (5174)...' -ForegroundColor Cyan
Write-Host '  [提示] 服务就绪后会自动弹出浏览器；关闭本窗口即可停止游戏服务。' -ForegroundColor DarkGray
Write-Host ''

$watcherScript = @"
`$health = '$HealthUrl'
`$web = '$WebUrl'
for (`$i = 0; `$i -lt 90; `$i++) {
  Start-Sleep -Milliseconds 500
  try {
    `$r1 = Invoke-WebRequest -Uri `$health -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    `$r2 = Invoke-WebRequest -Uri `$web -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    if (`$r1.StatusCode -eq 200 -and `$r2.StatusCode -eq 200) {
      Start-Process `$web
      break
    }
  } catch {}
}
"@
$encoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($watcherScript))
Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', $encoded

pnpm dev
