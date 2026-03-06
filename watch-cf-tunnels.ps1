# watch-cf-tunnels.ps1
# Monitors Cloudflare tunnels and auto-restarts them + updates .env files if they die.
# Run this in a dedicated terminal during your demo.

param()

$BackendPort   = 5000
$FrontendPort  = 3000
$BackendLog    = "C:\Video-Conferencing\cf-backend2.log"
$FrontendLog   = "C:\Video-Conferencing\cf-frontend2.log"
$EnvLocal      = "C:\Video-Conferencing\frontend\.env.local"
$BackendEnv    = "C:\Video-Conferencing\backend\.env"

function Get-TunnelUrl([string]$LogFile) {
    if (-not (Test-Path $LogFile)) { return $null }
    $lines = Get-Content $LogFile -Encoding UTF8
    $joined = $lines -join " "
    $m = [regex]::Match($joined, 'https://[a-z0-9-]+\.trycloudflare\.com')
    if ($m.Success) { return $m.Value }
    return $null
}

function Start-Tunnel([int]$Port, [string]$LogFile) {
    Remove-Item $LogFile -ErrorAction SilentlyContinue
    $proc = Start-Process -FilePath "cloudflared" `
        -ArgumentList "tunnel --url http://localhost:$Port --no-autoupdate" `
        -RedirectStandardError $LogFile `
        -NoNewWindow -PassThru
    return $proc
}

function Update-EnvFiles([string]$BackendUrl, [string]$FrontendUrl) {
    # Update frontend .env.local
    $content = Get-Content $EnvLocal -Raw
    $content = $content -replace 'NEXT_PUBLIC_API_URL=https?://[^\r\n]+', "NEXT_PUBLIC_API_URL=$BackendUrl"
    Set-Content $EnvLocal $content -NoNewline

    # Update backend .env
    $bcontent = Get-Content $BackendEnv -Raw
    $bcontent = $bcontent -replace 'ALLOWED_ORIGINS=[^\r\n]+', "ALLOWED_ORIGINS=http://localhost:3000,$BackendUrl,$FrontendUrl"
    Set-Content $BackendEnv $bcontent -NoNewline

    Write-Host "[watch] .env files updated with new URLs" -ForegroundColor Green
}

function Wait-ForUrl([string]$LogFile, [int]$TimeoutSec = 20) {
    $elapsed = 0
    while ($elapsed -lt $TimeoutSec) {
        Start-Sleep 2; $elapsed += 2
        $url = Get-TunnelUrl $LogFile
        if ($url) { return $url }
    }
    return $null
}

# ── Initial start ─────────────────────────────────────────────────────────────
Write-Host "[watch] Starting tunnels..." -ForegroundColor Cyan
$bProc = Start-Tunnel $BackendPort  $BackendLog
$fProc = Start-Tunnel $FrontendPort $FrontendLog

Write-Host "[watch] Waiting for tunnel URLs..." -ForegroundColor Cyan
Start-Sleep 12

$bUrl = Wait-ForUrl $BackendLog
$fUrl = Wait-ForUrl $FrontendLog

if ($bUrl -and $fUrl) {
    Write-Host ""
    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host " Backend:  $bUrl"
    Write-Host " Frontend: $fUrl"
    Write-Host " >> Share: $fUrl" -ForegroundColor Green
    Write-Host "==========================================" -ForegroundColor Cyan
    Update-EnvFiles $bUrl $fUrl
} else {
    Write-Host "[watch] WARNING: Could not detect tunnel URLs. Check logs." -ForegroundColor Yellow
}

# ── Watch loop ────────────────────────────────────────────────────────────────
Write-Host "[watch] Monitoring tunnels... (Ctrl+C to stop)" -ForegroundColor Cyan

while ($true) {
    Start-Sleep 30

    $bAlive = $bProc -and !$bProc.HasExited
    $fAlive = $fProc -and !$fProc.HasExited

    if (-not $bAlive -or -not $fAlive) {
        Write-Host "[watch] Tunnel died! Restarting both..." -ForegroundColor Red

        if ($bProc -and !$bProc.HasExited) { $bProc.Kill() }
        if ($fProc -and !$fProc.HasExited) { $fProc.Kill() }

        Start-Sleep 2
        $bProc = Start-Tunnel $BackendPort  $BackendLog
        $fProc = Start-Tunnel $FrontendPort $FrontendLog

        Write-Host "[watch] Waiting for new URLs..." -ForegroundColor Yellow
        Start-Sleep 12

        $bUrl = Wait-ForUrl $BackendLog 30
        $fUrl = Wait-ForUrl $FrontendLog 30

        if ($bUrl -and $fUrl) {
            Write-Host ""
            Write-Host "==========================================" -ForegroundColor Cyan
            Write-Host " NEW Backend:  $bUrl"
            Write-Host " NEW Frontend: $fUrl"
            Write-Host " >> Share NEW URL: $fUrl" -ForegroundColor Green
            Write-Host "==========================================" -ForegroundColor Cyan
            Update-EnvFiles $bUrl $fUrl
            Write-Host "[watch] IMPORTANT: Restart both dev servers now!" -ForegroundColor Red
        }
    }
}
