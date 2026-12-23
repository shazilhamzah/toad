<#
.SYNOPSIS
    Connects Windows to Tailscale and verifies reachability of the Redmi Note 13 Pro Termux SSH server.

.DESCRIPTION
    Starts/verifies the local Tailscale client, inspects `tailscale status --json` to confirm
    both the local node and the target phone are online, runs `tailscale ping`, and tests TCP
    connectivity on the Termux SSH port (default 8022). Prints actionable next steps if either
    Tailscale or sshd on the phone is unreachable.

.PARAMETER PhoneIp
    Tailscale IPv4 address of the Redmi Note 13 Pro. Default: 100.64.0.10

.PARAMETER PhoneDns
    Tailscale MagicDNS name of the Redmi Note 13 Pro. Default: my-phone.example.ts.net

.PARAMETER SshPort
    Termux sshd TCP port. Default: 8022

.PARAMETER TimeoutSeconds
    Timeout in seconds for `tailscale up`. Default: 15
#>
[CmdletBinding()]
param(
    [string]$PhoneIp = '100.64.0.10',
    [string]$PhoneDns = 'my-phone.example.ts.net',
    [int]$SshPort = 8022,
    [int]$TimeoutSeconds = 15
)

$ErrorActionPreference = 'Stop'

Write-Host '=== Tailscale & Phone Connectivity Check ===' -ForegroundColor Cyan

# 1. Verify tailscale CLI is installed
$tailscaleCmd = Get-Command tailscale -ErrorAction SilentlyContinue
if (-not $tailscaleCmd) {
    Write-Error 'Tailscale CLI not found in PATH. Install Tailscale for Windows from https://tailscale.com/download/windows and retry.'
    exit 1
}

# 2. Bring Tailscale up
Write-Host "[1/4] Running tailscale up --timeout=${TimeoutSeconds}s ..." -ForegroundColor Gray
& tailscale up "--timeout=${TimeoutSeconds}s"
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Write-Host 'ERROR: tailscale up failed.' -ForegroundColor Red
    Write-Host 'Next steps:' -ForegroundColor Yellow
    Write-Host '  - Open the Tailscale app in the Windows system tray and ensure you are signed in.'
    Write-Host '  - If prompted for login, complete authentication in your browser and re-run this script.'
    exit 1
}

# 3. Inspect tailscale status --json
Write-Host '[2/4] Checking tailscale status --json ...' -ForegroundColor Gray
$statusRaw = & tailscale status --json 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to query tailscale status --json: $statusRaw"
    exit 1
}

$status = $statusRaw | ConvertFrom-Json

$localOnline = $false
if ($status.Self -and $status.Self.Online -eq $true -and $status.BackendState -eq 'Running') {
    $localOnline = $true
}

if (-not $localOnline) {
    Write-Host "ERROR: Local Tailscale node is not online (BackendState=$($status.BackendState))." -ForegroundColor Red
    Write-Host 'Next steps:' -ForegroundColor Yellow
    Write-Host '  - Verify the Tailscale Windows service is running and connected.'
    exit 1
}
Write-Host "  Local node online: $($status.Self.HostName) ($($status.Self.TailscaleIPs -join ', '))" -ForegroundColor Green

$phonePeer = $null
if ($status.Peer) {
    foreach ($prop in $status.Peer.PSObject.Properties) {
        $peer = $prop.Value
        $hasIp = $false
        if ($peer.TailscaleIPs) {
            foreach ($ip in $peer.TailscaleIPs) {
                if ($ip -eq $PhoneIp) {
                    $hasIp = $true
                    break
                }
            }
        }
        $matchesDns = $false
        if ($peer.DNSName -and $peer.DNSName.TrimEnd('.') -eq $PhoneDns.TrimEnd('.')) {
            $matchesDns = $true
        }
        if ($hasIp -or $matchesDns) {
            $phonePeer = $peer
            break
        }
    }
}

if (-not $phonePeer) {
    Write-Host "ERROR: Phone ($PhoneIp / $PhoneDns) was not found in your Tailscale tailnet." -ForegroundColor Red
    Write-Host 'Next steps:' -ForegroundColor Yellow
    Write-Host '  - Install Tailscale on the Redmi Note 13 Pro and sign in to the same Tailscale account.'
    Write-Host '  - Verify the phone Tailscale IP matches 100.64.0.10 (or pass -PhoneIp <ip>).'
    exit 1
}

if (-not $phonePeer.Online) {
    Write-Host "ERROR: Phone '$($phonePeer.HostName)' ($PhoneIp) is currently OFFLINE in Tailscale." -ForegroundColor Red
    Write-Host 'Next steps on the Redmi Note 13 Pro:' -ForegroundColor Yellow
    Write-Host '  1. Open the Tailscale app and ensure the VPN toggle is ON.'
    Write-Host '  2. Set Tailscale battery usage to Unrestricted (HyperOS Settings -> Apps -> Tailscale -> Battery).'
    Write-Host '  3. Ensure Wi-Fi or mobile data is connected, then re-run this script.'
    exit 1
}
Write-Host "  Phone online: $($phonePeer.HostName) ($PhoneIp)" -ForegroundColor Green

# 4. Tailscale ping
Write-Host "[3/4] Running tailscale ping -c 2 $PhoneIp ..." -ForegroundColor Gray
& tailscale ping -c 2 $PhoneIp
if ($LASTEXITCODE -ne 0) {
    Write-Host "WARNING: tailscale ping to $PhoneIp returned non-zero exit code ($LASTEXITCODE)." -ForegroundColor Yellow
}

# 5. Test TCP port 8022
Write-Host "[4/4] Testing TCP port $SshPort on $PhoneIp ..." -ForegroundColor Gray
$tcpResult = Test-NetConnection -ComputerName $PhoneIp -Port $SshPort -WarningAction SilentlyContinue
if ($tcpResult.TcpTestSucceeded) {
    Write-Host "  TCP port $SshPort is OPEN and reachable." -ForegroundColor Green
    Write-Host ''
    Write-Host 'Ready! Next step:' -ForegroundColor Cyan
    Write-Host '  - First time: .\scripts\windows\setup-ssh.ps1 -TermuxUser <u0_aXXX>'
    Write-Host '  - Already configured: ssh termux-n8n'
    exit 0
}
else {
    Write-Host "ERROR: Phone is online on Tailscale, but TCP port $SshPort is NOT reachable." -ForegroundColor Red
    Write-Host 'Next steps on the Redmi Note 13 Pro (in Termux):' -ForegroundColor Yellow
    Write-Host '  1. Open Termux on the phone.'
    Write-Host '  2. Start the SSH daemon:  sshd'
    Write-Host '  3. Verify it is listening:  pgrep -a sshd'
    Write-Host '  4. Re-run this script.'
    exit 1
}
