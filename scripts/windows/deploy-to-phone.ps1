<#
.SYNOPSIS
    Deploys phone scripts and n8n workflows from Windows to Termux and Ubuntu proot-distro.

.DESCRIPTION
    Copies `scripts/phone/*` (including `discord-bridge/package.json` and `discord-bridge/index.js`)
    `app/` (the Toad app) and `workflows/*.json` to `termux-n8n:~/homelab-deploy/` via `scp -r`, normalizes CRLF to LF
    line endings (`sed -i 's/\r$//'`), and mirrors them into Ubuntu `proot-distro` at
    `/root/n8n-server/` (including `/root/n8n-server/workflows/`).
    Optionally runs the Termux bootstrap script (`-RunBootstrap`) and/or the Ubuntu install
    script (`-RunUbuntuInstall`).

.PARAMETER Alias
    SSH config Host alias for the phone. Default: termux-n8n

.PARAMETER RunBootstrap
    If specified, executes the Termux bootstrap script on the phone after uploading files.

.PARAMETER RunUbuntuInstall
    If specified, executes the Ubuntu setup/install script inside proot-distro after mirroring.
#>
[CmdletBinding()]
param(
    [string]$Alias = 'termux-n8n',
    [switch]$RunBootstrap,
    [switch]$RunUbuntuInstall
)

$ErrorActionPreference = 'Stop'

foreach ($tool in @('ssh', 'scp')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Write-Error "Required tool '$tool' not found in PATH."
        exit 1
    }
}

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$phoneScriptsDir = Join-Path $repoRoot 'scripts\phone'
$workflowsDir = Join-Path $repoRoot 'workflows'
$appDir = Join-Path $repoRoot 'app'

if (-not (Test-Path $phoneScriptsDir)) {
    Write-Error "Phone scripts directory not found: $phoneScriptsDir"
    exit 1
}

Write-Host "=== Deploying Toad to '$Alias' ===" -ForegroundColor Cyan

# 1. Prepare remote staging directories
Write-Host '[1/5] Preparing ~/homelab-deploy on Termux ...' -ForegroundColor Gray
& ssh $Alias 'mkdir -p ~/homelab-deploy/phone ~/homelab-deploy/workflows'
if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to connect to '$Alias' via SSH. Run connect-tailscale.ps1 / setup-ssh.ps1 first."
    exit 1
}

# 2. Copy scripts/phone/* via scp -r
Write-Host '[2/5] Copying scripts/phone/* to ~/homelab-deploy/phone/ ...' -ForegroundColor Gray
$phoneItems = Get-ChildItem -Path $phoneScriptsDir
if ($phoneItems.Count -eq 0) {
    Write-Warning "No files found in $phoneScriptsDir"
}
else {
    foreach ($item in $phoneItems) {
        & scp -r $item.FullName "${Alias}:~/homelab-deploy/phone/"
        if ($LASTEXITCODE -ne 0) {
            Write-Error "scp failed for $($item.FullName)"
            exit 1
        }
    }
}

# The Toad app that toad-app serves
if (Test-Path $appDir) {
    & scp -r $appDir "${Alias}:~/homelab-deploy/"
    if ($LASTEXITCODE -ne 0) {
        Write-Error 'scp failed for app/'
        exit 1
    }
}

# 3. Copy workflows/*.json via scp
Write-Host '[3/5] Copying workflows/*.json to ~/homelab-deploy/workflows/ ...' -ForegroundColor Gray
if (Test-Path $workflowsDir) {
    $workflowFiles = Get-ChildItem -Path $workflowsDir -Filter '*.json' -File
    if ($workflowFiles.Count -gt 0) {
        foreach ($wf in $workflowFiles) {
            & scp $wf.FullName "${Alias}:~/homelab-deploy/workflows/"
            if ($LASTEXITCODE -ne 0) {
                Write-Error "scp failed for $($wf.FullName)"
                exit 1
            }
        }
    }
    else {
        Write-Warning "No .json files found in $workflowsDir"
    }
}
else {
    Write-Warning "Workflows directory not found: $workflowsDir"
}

# 4. Normalize LF line endings and set executable bit on shell/python scripts
Write-Host '[4/5] Normalizing LF line endings in ~/homelab-deploy ...' -ForegroundColor Gray
$normalizeCmd = @'
find ~/homelab-deploy -type f \( -name "*.sh" -o -name "*.py" -o -name "*.json" -o -name "*.js" -o -name "*.cjs" -o -name "*.mjs" -o -name "*.txt" -o -name "*.md" -o -name "*.env*" \) -exec sed -i 's/\r$//' {} +
find ~/homelab-deploy -type f \( -name "*.sh" -o -name "*.py" \) -exec chmod +x {} +
'@
$normalizeB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($normalizeCmd -replace "`r`n", "`n")))
& ssh $Alias "printf '%s' '$normalizeB64' | base64 -d | bash -s"
if ($LASTEXITCODE -ne 0) {
    Write-Error 'Failed to normalize line endings on remote host.'
    exit 1
}

# Optional: Run Termux bootstrap
if ($RunBootstrap) {
    Write-Host '[Optional] Running Termux bootstrap script ...' -ForegroundColor Yellow
    $bootstrapCmd = @'
if [ -f ~/homelab-deploy/phone/bootstrap-termux.sh ]; then
    bash ~/homelab-deploy/phone/bootstrap-termux.sh
elif [ -f ~/homelab-deploy/phone/01-termux-bootstrap.sh ]; then
    bash ~/homelab-deploy/phone/01-termux-bootstrap.sh
else
    echo "ERROR: No Termux bootstrap script found in ~/homelab-deploy/phone/" >&2
    exit 1
fi
'@
    $bootstrapCmd = $bootstrapCmd -replace "`r`n", "`n"
    & ssh $Alias $bootstrapCmd
    if ($LASTEXITCODE -ne 0) {
        Write-Error 'Termux bootstrap script failed.'
        exit 1
    }
}

# 5. Mirror into Ubuntu proot-distro at /root/n8n-server/
Write-Host '[5/5] Mirroring into Ubuntu proot-distro (/root/n8n-server/) ...' -ForegroundColor Gray
$mirrorCmd = @'
if ! command -v proot-distro >/dev/null 2>&1; then
    echo "WARNING: proot-distro is not installed yet. Re-run with -RunBootstrap to install Ubuntu first." >&2
    exit 2
fi
if ! proot-distro login ubuntu -- true >/dev/null 2>&1; then
    echo "WARNING: Ubuntu rootfs is not installed yet. Re-run with -RunBootstrap to install Ubuntu first." >&2
    exit 2
fi
proot-distro login ubuntu -- bash -lc "mkdir -p /root/n8n-server/workflows"
tar -C ~/homelab-deploy/phone -cf - . | proot-distro login ubuntu -- tar -C /root/n8n-server -xf -
if [ -d ~/homelab-deploy/workflows ] && [ "$(ls -A ~/homelab-deploy/workflows 2>/dev/null)" ]; then
    tar -C ~/homelab-deploy/workflows -cf - . | proot-distro login ubuntu -- tar -C /root/n8n-server/workflows -xf -
fi
if [ -d ~/homelab-deploy/app ]; then
    proot-distro login ubuntu -- mkdir -p /root/n8n-server/app
    tar -C ~/homelab-deploy/app -cf - . | proot-distro login ubuntu -- tar -C /root/n8n-server/app -xf -
fi
proot-distro login ubuntu -- bash -lc "find /root/n8n-server -type f -name '*.sh' -exec chmod +x {} +"
echo "Mirrored to /root/n8n-server/ successfully."
'@
$mirrorB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($mirrorCmd -replace "`r`n", "`n")))
& ssh $Alias "printf '%s' '$mirrorB64' | base64 -d | bash -s"
$mirrorExit = $LASTEXITCODE
if ($mirrorExit -eq 2) {
    Write-Warning 'Ubuntu proot-distro is not installed yet on Termux. Run deploy-to-phone.ps1 -RunBootstrap first.'
    if ($RunUbuntuInstall) {
        Write-Error 'Cannot run -RunUbuntuInstall before Ubuntu proot-distro is installed.'
        exit 1
    }
    exit 0
}
elseif ($mirrorExit -ne 0) {
    Write-Error "Failed to mirror files into Ubuntu proot-distro (exit code $mirrorExit)."
    exit 1
}

# Optional: Run Ubuntu install
if ($RunUbuntuInstall) {
    Write-Host '[Optional] Running Ubuntu install script inside proot-distro ...' -ForegroundColor Yellow
    $ubuntuCmd = @'
proot-distro login ubuntu -- bash -lc '
set -e
cd /root/n8n-server
if [ -f 02-ubuntu-install-n8n.sh ]; then
    bash 02-ubuntu-install-n8n.sh
elif [ -f install-ubuntu.sh ]; then
    bash install-ubuntu.sh
elif [ -f 02-ubuntu-setup.sh ]; then
    bash 02-ubuntu-setup.sh
else
    echo "ERROR: No Ubuntu install script found in /root/n8n-server/" >&2
    exit 1
fi
'
'@
    $ubuntuCmd = $ubuntuCmd -replace "`r`n", "`n"
    & ssh $Alias $ubuntuCmd
    if ($LASTEXITCODE -ne 0) {
        Write-Error 'Ubuntu install script failed.'
        exit 1
    }
}

Write-Host ''
Write-Host 'Deployment complete!' -ForegroundColor Green
Write-Host "  Termux staging : ~/homelab-deploy/"
Write-Host "  Ubuntu target  : /root/n8n-server/ (workflows in /root/n8n-server/workflows/)"
