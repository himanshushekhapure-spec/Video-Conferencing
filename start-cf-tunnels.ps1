# start-cf-tunnels.ps1 - ONE Cloudflare tunnel to the frontend (port 3000)
#
# BEFORE RUNNING: start backend (5000) and frontend (3000):
#   Terminal 1: cd backend && npm run dev
#   Terminal 2: cd frontend && npm run dev
# Then run this script. Share the URL with the other person.
# (No proxy needed - Next.js rewrites /api and /socket.io to the backend.)
param()

$frontendPort = 3000
$logFile      = "C:\Video-Conferencing\cf-tunnel.log"
Remove-Item $logFile -ErrorAction SilentlyContinue

Write-Host "Starting tunnel to frontend (port $frontendPort)..."
Write-Host "Make sure backend (:5000) and frontend (:3000) are already running."
Write-Host ""
$tunnelProc = Start-Process -FilePath "cloudflared" `
    -ArgumentList "tunnel --url http://localhost:$frontendPort --no-autoupdate" `
    -RedirectStandardError $logFile `
    -NoNewWindow -PassThru

Write-Host "Waiting 12 seconds for tunnel to connect..."
Start-Sleep 12

function Get-CfUrl {
    param([string]$LogFile)
    if (-not (Test-Path $LogFile)) { return "Log not found: $LogFile" }
    $lines = Get-Content $LogFile -Encoding UTF8
    $joined = $lines -join " "
    $m = [regex]::Match($joined, 'https://[a-zA-Z0-9\-]+\.trycloudflare\.com')
    if ($m.Success) { return $m.Value }
    return "URL not detected yet - check $LogFile"
}

$shareUrl = Get-CfUrl $logFile

Write-Host ""
Write-Host "=========================================="
Write-Host " Cloudflare Tunnel (single URL)"
Write-Host "=========================================="
Write-Host " Share this URL: $shareUrl"
Write-Host "=========================================="
Write-Host ""
Write-Host " Both you and the other person open this SAME URL. Video + signaling go through one tunnel."
Write-Host ""

"$shareUrl" | Out-File "C:\Video-Conferencing\cf-tunnel-urls.txt" -Encoding utf8

Write-Host "Tunnel PID: $($tunnelProc.Id). Press Ctrl+C to stop."
Wait-Process -Id $tunnelProc.Id
