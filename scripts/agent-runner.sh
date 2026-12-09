#!/bin/sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)

case "$(uname -s)" in
  Linux)
    unit=sheepfold-agent-runner.service
    target="$HOME/.config/systemd/user/$unit"
    case "${1:-}" in
      install)
        mkdir -p "$(dirname "$target")"
        sed -e "s#__REPO__#$root#g" "$root/deploy/systemd/$unit" > "$target"
        systemctl --user daemon-reload
        systemctl --user enable --now "$unit"
        systemctl --user restart --no-block "$unit"
        echo "已安装并请求重启（手上有 agent 任务时等它跑完），日志：journalctl --user -u $unit -f"
        ;;
      uninstall)
        systemctl --user disable --now "$unit" 2>/dev/null || true
        rm -f "$target"
        systemctl --user daemon-reload
        echo "已停止并移除"
        ;;
      # 不等重启完成：手上有 agent 任务时，旧进程要等它跑完才退出
      restart)
        systemctl --user restart --no-block "$unit"
        echo "已请求重启 agent-runner：手上有 agent 任务时等它跑完再重启，进度看 systemctl --user status $unit"
        ;;
      logs) journalctl --user -u "$unit" -n 100 -f ;;
      *) echo "用法：$0 install | uninstall | restart | logs" >&2; exit 1 ;;
    esac
    ;;
  *)
    echo "只支持在 Linux 运行机上安装，当前系统：$(uname -s)" >&2
    exit 1
    ;;
esac
