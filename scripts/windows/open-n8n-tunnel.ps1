<#
.SYNOPSIS
    Opens a local SSH port-forward tunnel to the n8n instance running on the phone.

.DESCRIPTION
    Forwards local port 5678 to 127.0.0.1:5678 on the Redmi Note 13 Pro via the configured
    SSH alias (default: termux-n8n). Prints the n8n UI URL and the Google/Microsoft OAuth2
    callback URL required when registering OAuth credentials.

.PARAMETER Alias
    SSH config Host alias for the phone. Default: termux-n8n

.PARAMETER LocalPort
    Local Windows port to bind. Default: 5678

.PARAMETER RemotePort
    Remote n8n port on the phone. Default: 5678
#>
[CmdletBinding()]
param(
    [string]$Alias = 'termux-n8n',
    [int]$LocalPort = 5678,
    [int]$RemotePort = 5678
)

$ErrorActionPreference = 'Stop'

if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
    Write-Error 'ssh not found in PATH. Enable Windows OpenSSH Client and retry.'
    exit 1
}

$localUrl = "http://localhost:${LocalPort}"
$oauthCallback = "${localUrl}/rest/oauth2-credential/callback"

Write-Host '=== n8n SSH Tunnel ===' -ForegroundColor Cyan
Write-Host "  SSH Target         : $Alias"
Write-Host "  n8n UI URL         : $localUrl" -ForegroundColor Green
Write-Host "  OAuth2 Callback URL: $oauthCallback" -ForegroundColor Yellow
Write-Host ''
Write-Host 'Tunnel is starting... Keep this window open while using n8n. Press Ctrl+C to close.' -ForegroundColor Gray

& ssh -N -L "${LocalPort}:127.0.0.1:${RemotePort}" -o ExitOnForwardFailure=yes $Alias
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Write-Host "SSH tunnel exited with code $LASTEXITCODE." -ForegroundColor Red
    Write-Host "Verify Tailscale & sshd are up (.\scripts\windows\connect-tailscale.ps1) and port $LocalPort is not already in use." -ForegroundColor Yellow
    exit $LASTEXITCODE
}
