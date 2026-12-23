#!/usr/bin/env bash
set -euo pipefail

unset PREFIX npm_config_prefix
export PATH="/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

BACKUP_DIR="/root/n8n-backups"
ENV_FILE="/root/n8n-server/.env"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
ISO_TIMESTAMP="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
FILENAME="n8n-backup-${TIMESTAMP}.tar.gz.enc"
ARCHIVE_PATH="${BACKUP_DIR}/n8n-backup-${TIMESTAMP}.tar.gz"
ENC_PATH="${BACKUP_DIR}/${FILENAME}"
STAGE_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "$STAGE_DIR"
  rm -f "$ARCHIVE_PATH"
}
trap cleanup EXIT

mkdir -p "$BACKUP_DIR" "$STAGE_DIR/workflows"

# Read N8N_ENCRYPTION_KEY from /root/n8n-server/.env
N8N_ENCRYPTION_KEY=""
if [ -f "$ENV_FILE" ]; then
  N8N_ENCRYPTION_KEY="$(
    grep -E '^[[:space:]]*(export[[:space:]]+)?N8N_ENCRYPTION_KEY=' "$ENV_FILE" \
      | tail -n 1 \
      | sed -E 's/^[[:space:]]*(export[[:space:]]+)?N8N_ENCRYPTION_KEY=//' \
      | sed -E "s/^['\"]//; s/['\"]$//" \
      | tr -d '\r'
  )"
fi

if [ -z "$N8N_ENCRYPTION_KEY" ]; then
  echo '{"ok":false,"error":"N8N_ENCRYPTION_KEY missing in /root/n8n-server/.env"}'
  exit 1
fi

# Export all n8n workflows
WORKFLOWS_EXPORTED=0
if command -v n8n >/dev/null 2>&1; then
  n8n export:workflow --backup --output="$STAGE_DIR/workflows" >/dev/null 2>&1 || true
  WORKFLOWS_EXPORTED="$(find "$STAGE_DIR/workflows" -maxdepth 2 -type f -name '*.json' 2>/dev/null | wc -l | tr -d ' ')"
fi

# Crash-safe hot backup of n8n SQLite database
if [ -f /root/.n8n/database.sqlite ]; then
  if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 /root/.n8n/database.sqlite ".backup '$STAGE_DIR/database.sqlite'"
  else
    cp /root/.n8n/database.sqlite "$STAGE_DIR/database.sqlite"
  fi
fi

# Crash-safe hot backup of discord-bridge state.db
if [ -f /root/n8n-server/state.db ]; then
  if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 /root/n8n-server/state.db ".backup '$STAGE_DIR/state.db'"
  else
    cp /root/n8n-server/state.db "$STAGE_DIR/state.db"
  fi
fi

# Include .env and ecosystem.config.js
if [ -f "$ENV_FILE" ]; then
  cp "$ENV_FILE" "$STAGE_DIR/.env"
fi

if [ -f /root/n8n-server/ecosystem.config.js ]; then
  cp /root/n8n-server/ecosystem.config.js "$STAGE_DIR/ecosystem.config.js"
fi

# Create compressed tarball
tar -C "$STAGE_DIR" -czf "$ARCHIVE_PATH" .

# Encrypt with OpenSSL AES-256-CBC + PBKDF2 and remove unencrypted tarball
export BACKUP_ENC_KEY="$N8N_ENCRYPTION_KEY"
openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -in "$ARCHIVE_PATH" -out "$ENC_PATH" -pass env:BACKUP_ENC_KEY
unset BACKUP_ENC_KEY
rm -f "$ARCHIVE_PATH"
chmod 600 "$ENC_PATH"

# Retain only the 7 most recent encrypted backups
ls -1t "${BACKUP_DIR}"/n8n-backup-*.tar.gz.enc 2>/dev/null | tail -n +8 | xargs -r rm -f

SIZE_BYTES="$(wc -c < "$ENC_PATH" | tr -d ' ')"

printf '{"ok":true,"file":"%s","filename":"%s","size_bytes":%s,"workflows_exported":%s,"timestamp":"%s"}\n' \
  "$ENC_PATH" "$FILENAME" "$SIZE_BYTES" "$WORKFLOWS_EXPORTED" "$ISO_TIMESTAMP"
