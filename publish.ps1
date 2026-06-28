param(
  [string]$Message = ""
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw '未找到 Node.js，请先安装 Node.js。' }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw '未找到 Git，请先安装 Git。' }

Write-Host '1/4 校验内容并生成网站…' -ForegroundColor Cyan
& node 'scripts/build-site.mjs'
if ($LASTEXITCODE -ne 0) { throw '内容校验失败，网站未发布。请根据上方提示修改 CSV。' }

$changes = & git status --porcelain
if (-not $changes) {
  Write-Host '内容没有变化，无需发布。' -ForegroundColor Yellow
  Write-Host '网站：https://scythezz.github.io/sciencebee/' -ForegroundColor Green
  exit 0
}

Write-Host '2/4 暂存内容与生成文件…' -ForegroundColor Cyan
& git add -- 'content' 'docs' 'exports' 'web' 'scripts' 'README.md' 'publish.ps1' 'publish.cmd' 'new-topic.cmd'
if ($LASTEXITCODE -ne 0) { throw 'git add 失败。' }

if (-not $Message) { $Message = 'Update science topics ' + (Get-Date -Format 'yyyy-MM-dd HH:mm') }
Write-Host '3/4 创建版本记录…' -ForegroundColor Cyan
& git commit -m $Message
if ($LASTEXITCODE -ne 0) { throw 'git commit 失败。' }

Write-Host '4/4 推送到 GitHub…' -ForegroundColor Cyan
& git push origin main
if ($LASTEXITCODE -ne 0) { throw 'git push 失败；本地版本已保存，可稍后重新运行发布脚本。' }

Write-Host ''
Write-Host '发布完成：https://scythezz.github.io/sciencebee/' -ForegroundColor Green
