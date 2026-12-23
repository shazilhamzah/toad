#!/data/data/com.termux/files/usr/bin/sh
# 24/7 Termux:Boot & manual launcher for n8n + discord-bridge inside Ubuntu proot-distro.
# Uses foreground `pm2-runtime` inside a detached Termux process so `proot` never exits
# when SSH disconnects or Termux:Boot finishes.

set -eu

termux-wake-lock || true
pgrep -x sshd >/dev/null 2>&1 || sshd

# Keep /root/n8n-server/.battery.json fresh every 60s for WF8 (instant reads inside Ubuntu proot)
BAT_PIDFILE="$HOME/.n8n-battery.pid"
if [ -x /data/data/com.termux/files/usr/bin/termux-battery-status ]; then
  OLD_BAT="$(cat "$BAT_PIDFILE" 2>/dev/null || true)"
  if [ -z "$OLD_BAT" ] || ! kill -0 "$OLD_BAT" 2>/dev/null; then
    nohup setsid sh -c '
      while true; do
        OUT="$(timeout 8 termux-battery-status 2>/dev/null || true)"
        if [ -n "$OUT" ]; then
          # Written straight into the Ubuntu folder: starting Ubuntu every minute for this wastes memory and battery.
          F="/data/data/com.termux/files/usr/var/lib/proot-distro/containers/ubuntu/rootfs/root/n8n-server/.battery.json"
          printf "%s\n" "$OUT" > "$F.tmp" 2>/dev/null && mv "$F.tmp" "$F" || true
        fi
        sleep 60
      done
    ' </dev/null >/dev/null 2>&1 &
    echo "$!" >"$BAT_PIDFILE"
  fi
fi

PIDFILE="$HOME/.n8n-proot.pid"
LOGFILE="$HOME/n8n-runtime.log"

if [ -f "$PIDFILE" ]; then
  OLD_PID="$(cat "$PIDFILE" 2>/dev/null || true)"
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    echo "n8n-server already running (PID $OLD_PID)."
    exit 0
  fi
fi

# Give network/Tailscale a few seconds on cold Android boot
if [ "${1:-}" != "--now" ]; then
  sleep 5
fi

nohup setsid proot-distro login ubuntu -- bash -lc '
  unset PREFIX npm_config_prefix
  export PATH="/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
  exec pm2-runtime start /root/n8n-server/ecosystem.config.js
' </dev/null >>"$LOGFILE" 2>&1 &

echo "$!" >"$PIDFILE"
echo "Started n8n-server + discord-bridge (PID $!, log: $LOGFILE)."
