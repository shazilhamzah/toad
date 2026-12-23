<#
.SYNOPSIS
    Configures passwordless SSH access from Windows to Termux on the Redmi Note 13 Pro.

.DESCRIPTION
    Verifies ~/.ssh/id_rsa.pub exists (or generates an ed25519 keypair if missing), copies
    the public key to Termux ~/.ssh/authorized_keys, idempotently adds or updates the Host
    entry in ~/.ssh/config with keepalive settings, and verifies passwordless login.

.PARAMETER TermuxUser
    Termux username (run `whoami` inside Termux, e.g. u0_a312). Mandatory.

.PARAMETER PhoneIp
    Tailscale IPv4 address of the phone. Default: 100.64.0.10

.PARAMETER Port
    Termux sshd port. Default: 8022

.PARAMETER Alias
    SSH config Host alias to create/update. Default: termux-n8n
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$TermuxUser,

    [string]$PhoneIp = '100.64.0.10',
    [int]$Port = 8022,
    [string]$Alias = 'termux-n8n'
)

$ErrorActionPreference = 'Stop'

Write-Host "=== Setting up SSH alias '$Alias' -> ${TermuxUser}@${PhoneIp}:${Port} ===" -ForegroundColor Cyan

# 1. Verify OpenSSH tools exist
foreach ($tool in @('ssh', 'ssh-keygen')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Write-Error "Required tool '$tool' not found in PATH. Enable Windows OpenSSH Client in Optional Features."
        exit 1
    }
}

# 2. Ensure ~/.ssh directory exists and locate or generate keypair
$sshDir = Join-Path $env:USERPROFILE '.ssh'
if (-not (Test-Path $sshDir)) {
    New-Item -ItemType Directory -Path $sshDir -Force | Out-Null
}

$rsaPubPath = Join-Path $sshDir 'id_rsa.pub'
$edPubPath = Join-Path $sshDir 'id_ed25519.pub'
$edPrivPath = Join-Path $sshDir 'id_ed25519'

if (Test-Path $rsaPubPath) {
    $pubKeyPath = $rsaPubPath
    $identityFile = '~/.ssh/id_rsa'
    Write-Host "[1/4] Found existing public key: $pubKeyPath" -ForegroundColor Green
}
elseif (Test-Path $edPubPath) {
    $pubKeyPath = $edPubPath
    $identityFile = '~/.ssh/id_ed25519'
    Write-Host "[1/4] Found existing ed25519 public key: $pubKeyPath" -ForegroundColor Green
}
else {
    Write-Host '[1/4] ~/.ssh/id_rsa.pub not found; generating ed25519 keypair ...' -ForegroundColor Yellow
    $comment = "$env:USERNAME@$env:COMPUTERNAME"
    & ssh-keygen -t ed25519 -f $edPrivPath -N '""' -C $comment
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $edPubPath)) {
        Write-Error 'Failed to generate ed25519 SSH keypair.'
        exit 1
    }
    $pubKeyPath = $edPubPath
    $identityFile = '~/.ssh/id_ed25519'
    Write-Host "  Generated $pubKeyPath" -ForegroundColor Green
}

# 3. Copy public key to Termux ~/.ssh/authorized_keys
Write-Host "[2/4] Copying public key to ${TermuxUser}@${PhoneIp}:${Port} (enter your Termux password if prompted) ..." -ForegroundColor Gray
$pubKeyContent = (Get-Content -Raw -Path $pubKeyPath).Trim()
if ([string]::IsNullOrWhiteSpace($pubKeyContent)) {
    Write-Error "Public key file '$pubKeyPath' is empty."
    exit 1
}

$remoteCmd = 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys'
$pubKeyContent | & ssh -p $Port -o StrictHostKeyChecking=accept-new "${TermuxUser}@${PhoneIp}" $remoteCmd
if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to copy public key to ${TermuxUser}@${PhoneIp}:${Port}. Verify Termux sshd is running and your Termux password is set (run 'passwd' in Termux)."
    exit 1
}
Write-Host '  Public key installed in Termux ~/.ssh/authorized_keys.' -ForegroundColor Green

# 4. Idempotently add or update Host block in ~/.ssh/config
Write-Host "[3/4] Updating $sshDir\config for Host '$Alias' ..." -ForegroundColor Gray
$configPath = Join-Path $sshDir 'config'
$newBlockLines = @(
    "Host $Alias",
    "    HostName $PhoneIp",
    "    User $TermuxUser",
    "    Port $Port",
    "    IdentityFile $identityFile",
    '    ServerAliveInterval 30',
    '    ServerAliveCountMax 3'
)
$newBlock = $newBlockLines -join "`n"

if (Test-Path $configPath) {
    $existingLines = Get-Content -Path $configPath
    $updatedLines = New-Object System.Collections.Generic.List[string]
    $inTargetBlock = $false
    $replaced = $false

    foreach ($line in $existingLines) {
        if ($line -match '^\s*Host\s+(.+)$') {
            $hostsOnLine = $Matches[1].Trim() -split '\s+'
            if ($hostsOnLine -contains $Alias) {
                if (-not $replaced) {
                    foreach ($bLine in $newBlockLines) {
                        $updatedLines.Add($bLine)
                    }
                    $replaced = $true
                }
                $inTargetBlock = $true
                continue
            }
            else {
                $inTargetBlock = $false
            }
        }

        if (-not $inTargetBlock) {
            $updatedLines.Add($line)
        }
    }

    if (-not $replaced) {
        if ($updatedLines.Count -gt 0 -and -not [string]::IsNullOrWhiteSpace($updatedLines[$updatedLines.Count - 1])) {
            $updatedLines.Add('')
        }
        foreach ($bLine in $newBlockLines) {
            $updatedLines.Add($bLine)
        }
    }

    $finalText = ($updatedLines -join "`n").TrimEnd() + "`n"
    [System.IO.File]::WriteAllText($configPath, $finalText, (New-Object System.Text.UTF8Encoding($false)))
}
else {
    [System.IO.File]::WriteAllText($configPath, ($newBlock + "`n"), (New-Object System.Text.UTF8Encoding($false)))
}
Write-Host "  Updated $configPath" -ForegroundColor Green

# 5. Verify passwordless login
Write-Host "[4/4] Verifying passwordless SSH login with 'ssh -o BatchMode=yes $Alias' ..." -ForegroundColor Gray
$verifyOut = & ssh -o BatchMode=yes $Alias 'whoami && uname -m' 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Passwordless verification failed: $verifyOut" -ForegroundColor Red
    Write-Host 'Check Termux ~/.ssh permissions (chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys) and retry.' -ForegroundColor Yellow
    exit 1
}

Write-Host '  Passwordless SSH verified!' -ForegroundColor Green
Write-Host "  Remote output: $($verifyOut -join ' | ')" -ForegroundColor Cyan
Write-Host ''
Write-Host "You can now connect anytime with: ssh $Alias" -ForegroundColor Green
