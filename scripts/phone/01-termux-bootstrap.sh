#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

echo "[1/6] Updating Termux packages..."
pkg update -y

echo "[2/6] Installing proot-distro and openssh..."
pkg install -y proot-distro openssh

echo "[3/6] Checking Ubuntu proot-distro installation..."
if ! proot-distro login ubuntu -- true >/dev/null 2>&1; then
  echo "Installing Ubuntu rootfs..."
  proot-distro install ubuntu
else
  echo "Ubuntu is already installed."
fi

echo "[4/6] Acquiring Termux wake lock..."
termux-wake-lock || echo "Warning: termux-wake-lock failed; ensure Termux has battery optimization disabled."

echo "[5/6] Configuring Termux:Boot startup script..."
mkdir -p "$HOME/.termux/boot"
if [ -f "$HOME/homelab-deploy/phone/start-n8n.sh" ]; then
  cp "$HOME/homelab-deploy/phone/start-n8n.sh" "$HOME/.termux/boot/start-n8n.sh"
  chmod +x "$HOME/.termux/boot/start-n8n.sh"
else
  echo "Warning: $HOME/homelab-deploy/phone/start-n8n.sh not found; skipping boot script copy."
fi

echo "[6/6] Syncing deployment files into Ubuntu /root/n8n-server/..."
proot-distro login ubuntu -- mkdir -p /root/n8n-server /root/n8n-server/workflows

if [ -d "$HOME/homelab-deploy/phone" ]; then
  tar -C "$HOME/homelab-deploy/phone" -cf - . | proot-distro login ubuntu -- tar -C /root/n8n-server -xf -
fi

if [ -d "$HOME/homelab-deploy/workflows" ]; then
  tar -C "$HOME/homelab-deploy/workflows" -cf - . | proot-distro login ubuntu -- tar -C /root/n8n-server/workflows -xf -
fi

proot-distro login ubuntu -- bash -lc 'chmod +x /root/n8n-server/*.sh 2>/dev/null || true'

echo "Termux bootstrap complete. Next: run 'proot-distro login ubuntu -- bash /root/n8n-server/02-ubuntu-install-n8n.sh'"
