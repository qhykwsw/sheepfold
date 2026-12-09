#!/bin/sh
set -eu
ports="3000 3100 3200 8001"
# 路径要和后台的 pc-part-desktop 组件一致，端口要和私有部分采价桌面的 vnc_port 一致
desktop_path=/pc-part-desktop
desktop_vnc=http://127.0.0.1:5911

case "${1:-}" in
  enable)
    for port in $ports; do
      tailscale serve --bg --yes --https="$port" "http://127.0.0.1:$port"
    done
    tailscale serve --bg --yes --https=3100 --set-path="$desktop_path" "$desktop_vnc"
    tailscale serve status
    ;;
  disable)
    tailscale serve --https=3100 --set-path="$desktop_path" off || true
    for port in $ports; do
      tailscale serve --https="$port" off || true
    done
    ;;
  status)
    tailscale serve status
    ;;
  *)
    echo "用法：$0 enable | disable | status" >&2
    exit 1
    ;;
esac
