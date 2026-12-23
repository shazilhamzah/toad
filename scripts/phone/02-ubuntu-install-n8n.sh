#!/usr/bin/env bash
set -euo pipefail

# Isolate Ubuntu Linux toolchain from inherited Termux Android binaries/PREFIX
unset PREFIX npm_config_prefix
export PATH="/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export DEBIAN_FRONTEND=noninteractive

echo "[1/7] Installing base Ubuntu packages..."
apt-get update
apt-get install -y curl ca-certificates gnupg build-essential python3 python3-setuptools sqlite3 jq

echo "[2/7] Checking Ubuntu Linux Node.js 24 LTS..."
NEED_NODE=0
if [ ! -x /usr/bin/node ]; then
  NEED_NODE=1
else
  NODE_MAJOR="$(/usr/bin/node -v | sed -E 's/^v([0-9]+).*/\1/')"
  if [ "${NODE_MAJOR:-0}" -lt 24 ]; then
    NEED_NODE=1
  fi
fi

if [ "$NEED_NODE" -eq 1 ]; then
  echo "Installing Ubuntu Linux Node.js 24 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
else
  echo "Ubuntu Linux Node.js $(/usr/bin/node -v) already satisfies >= 24."
fi
echo "Active node: $(command -v node) ($(node -p 'process.platform + "/" + process.arch'))"

echo "[3/7] Checking n8n@stable and pm2..."
if ! command -v n8n >/dev/null 2>&1 || ! command -v pm2 >/dev/null 2>&1; then
  npm install -g n8n@stable pm2
else
  echo "n8n and pm2 are already installed."
fi

echo "[4/7] Checking Antigravity CLI (agy)..."
export PATH="$HOME/.local/bin:$PATH"
for rcfile in /root/.bashrc /root/.profile; do
  touch "$rcfile"
  if ! grep -qF '.local/bin' "$rcfile"; then
    printf '\nexport PATH="$HOME/.local/bin:$PATH"\n' >> "$rcfile"
  fi
done

if ! command -v agy >/dev/null 2>&1; then
  echo "Installing official Antigravity CLI (agy)..."
  if curl -fsSL https://antigravity.google/cli/install.sh | bash; then
    if command -v agy >/dev/null 2>&1; then
      echo "Verified agy CLI: $(agy --version || true)"
      echo "REMINDER: Run 'agy login --no-browser' to authenticate."
    else
      echo "Warning: agy installer completed, but 'agy' was not found in PATH ($PATH)."
      echo "Verify ~/.local/bin/agy and run 'agy login --no-browser'."
    fi
  else
    echo "Warning: Antigravity CLI installation failed (non-fatal). Continuing..."
    echo "Install manually later and run 'agy login --no-browser'."
  fi
else
  echo "Antigravity CLI already installed: $(agy --version || true)"
fi

echo "[5/7] Installing discord-bridge dependencies..."
cd /root/n8n-server/discord-bridge
npm install --omit=dev

echo "[6/7] Checking /root/n8n-server/.env..."
ENV_FILE="/root/n8n-server/.env"
if [ ! -f "$ENV_FILE" ]; then
  N8N_KEY="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  BRIDGE_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  cat > "$ENV_FILE" <<EOF
N8N_ENCRYPTION_KEY=${N8N_KEY}
BRIDGE_SHARED_SECRET=${BRIDGE_SECRET}
DISCORD_BOT_TOKEN=
DISCORD_CHANNEL_ID=
DISCORD_ALLOWED_USER_IDS=
AI_BACKEND=agy
EOF
  chmod 600 "$ENV_FILE"
  echo "Generated new $ENV_FILE (chmod 600)."
else
  chmod 600 "$ENV_FILE"
  echo "Existing $ENV_FILE preserved (not overwritten)."
fi

echo "[7/7] Starting/reloading PM2 services..."
pm2 startOrReload /root/n8n-server/ecosystem.config.js --update-env
pm2 save

echo "=== Health Status ==="
echo "Node: $(node -v)"
echo "n8n:  $(n8n --version)"
echo "agy:  $(agy --version 2>/dev/null || echo 'not installed / not in PATH')"
pm2 list
