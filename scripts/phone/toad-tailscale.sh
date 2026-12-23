#!/bin/sh
# Toad's own Tailscale device. It only gives the app a private https address:
# no root network access, and no log upload. A clean environment is needed, or it hangs under pm2.
# It runs as the phone's real Termux user, because commands to it arrive from that user, not Ubuntu's root.

# Once the device is approved, share the app at https://toad.<tailnet> inside the tailnet only (never Funnel),
# and write the address down so the app can point to it. Safe to repeat.
(
  ts="/root/tailscale/tailscale --socket=/root/tailscale/ts.sock"
  file=/root/n8n-server/.toad-secure-url
  field() { $ts status --json 2>/dev/null | sed -n "s/^[ \t]*\"$1\": \"\([^\"]*\)\".*/\1/p" | head -n 1; }
  sleep 5
  while :; do
    if [ "$(field BackendState)" = Running ]; then
      name=$(field DNSName)
      name=${name%.}
      if [ -n "$name" ] && timeout 60 $ts serve --bg --https=443 http://127.0.0.1:3458; then
        printf 'https://%s' "$name" > "$file"
        exit 0
      fi
    fi
    sleep 15
  done
) </dev/null &

uid=$(awk '/^Uid:/{print $2}' /proc/self/status)
exec env -i HOME=/root PATH=/usr/sbin:/usr/bin:/sbin:/bin \
  setpriv --reuid="$uid" --regid="$uid" --clear-groups /root/tailscale/tailscaled \
  --tun=userspace-networking --socket=/root/tailscale/ts.sock --statedir=/root/tailscale/state \
  --port=0 --no-logs-no-support </dev/null
