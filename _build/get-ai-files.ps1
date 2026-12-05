# AS Forge: download the AI engine files to your own computer. Run from your repo folder (E:\asforge-repo).
# Nothing here needs an account, a key or a password. It only downloads public files and checks them.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$ortVer   = '1.22.0'
$modelUrl = 'https://huggingface.co/OwlMaster/AllFilesRope/resolve/main/realesr-general-x4v3.onnx'
$modelSha = '09b757accd747d7e423c1d352b3e8f23e77cc5742d04bae958d4eb8082b76fa4'
$repo = (Get-Location).Path
if (-not (Test-Path (Join-Path $repo 'wrangler.jsonc'))) { Write-Host 'Please run this from your repo folder (the one that has wrangler.jsonc), for example E:\asforge-repo.' -ForegroundColor Red; exit 1 }
$ortDir = Join-Path $repo ("js\vendor\ort-" + $ortVer)
$modDir = Join-Path $repo 'models'
New-Item -ItemType Directory -Force -Path $ortDir, $modDir | Out-Null
$tmp = Join-Path $env:TEMP 'asforge-ai'
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

Write-Host "1/4 Downloading ONNX Runtime Web $ortVer (about 15 MB packed)..."
$tgz = Join-Path $tmp 'ort.tgz'
Invoke-WebRequest -UseBasicParsing -Uri "https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-$ortVer.tgz" -OutFile $tgz
tar -xzf $tgz -C $tmp
$dist = Join-Path $tmp 'package\dist'
$need = @('ort.webgpu.min.mjs', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm')
$bad = $false
foreach ($f in $need) {
  $p = Join-Path $dist $f
  if (-not (Test-Path $p)) { Write-Host "MISSING in the package: $f" -ForegroundColor Red; $bad = $true; continue }
  $size = (Get-Item $p).Length
  if ($size -ge 25MB) { Write-Host "TOO BIG for Cloudflare (25 MiB limit): $f is $([math]::Round($size/1MB,1)) MB" -ForegroundColor Red; $bad = $true; continue }
  Copy-Item $p (Join-Path $ortDir $f) -Force
  Write-Host ("   ok  {0}  {1} MB" -f $f, [math]::Round($size / 1MB, 2))
}
if ($bad) {
  Write-Host 'Stopping. These files exist in the package:' -ForegroundColor Yellow
  Get-ChildItem $dist -Filter 'ort*' | ForEach-Object { Write-Host ("   {0}  {1} MB" -f $_.Name, [math]::Round($_.Length / 1MB, 2)) }
  Write-Host 'Copy that list and send it to Claude.' -ForegroundColor Yellow
  exit 1
}
$lic = Join-Path $tmp 'package\LICENSE'
if (Test-Path $lic) { Copy-Item $lic (Join-Path $ortDir 'LICENSE-onnxruntime-web.txt') -Force }

Write-Host '2/4 Downloading the Real-ESRGAN model (about 5 MB)...'
$mp = Join-Path $modDir 'realesr-general-x4v3.onnx'
Invoke-WebRequest -UseBasicParsing -Uri $modelUrl -OutFile $mp
$got = (Get-FileHash -Algorithm SHA256 $mp).Hash.ToLower()
if ($got -ne $modelSha) {
  Remove-Item -Force $mp
  Write-Host "The model file did not match the expected fingerprint, so it was deleted. Got $got" -ForegroundColor Red
  Write-Host 'Send this message to Claude. Do not use this file.' -ForegroundColor Yellow
  exit 1
}
Write-Host ("   ok  realesr-general-x4v3.onnx  {0} MB, fingerprint matches" -f [math]::Round((Get-Item $mp).Length / 1MB, 2))

Write-Host '3/4 Saving the licence text...'
try {
  Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/xinntao/Real-ESRGAN/master/LICENSE' -OutFile (Join-Path $modDir 'LICENSE-Real-ESRGAN.txt')
  Write-Host '   ok  LICENSE-Real-ESRGAN.txt'
} catch { Write-Host '   could not download the Real-ESRGAN licence text. Please tell Claude.' -ForegroundColor Yellow }

Write-Host '4/4 Cleaning up...'
Remove-Item -Recurse -Force $tmp
Write-Host ''
Write-Host 'Done. Next: git add -A, git commit, git pull --no-rebase --no-edit, git push.' -ForegroundColor Green
