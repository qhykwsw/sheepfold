#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
env_value() { sed -n "s/^$1=//p" .env 2>/dev/null | tail -n 1; }
host=${SHEEPFOLD_HOST:-$(env_value SHEEPFOLD_HOST)}
dir=${SHEEPFOLD_DIR:-$(env_value SHEEPFOLD_DIR)}
if [ -z "$host" ]; then
  echo "没有设置 SHEEPFOLD_HOST（运行机的 SSH 主机名或别名），写进 .env 或环境变量" >&2
  exit 1
fi
# 交互式 zsh 才用得上运行机 ~/.zshrc 里的 PATH（nvm 装的 Node 和 pnpm）
ssh "$host" "zsh -ic 'cd ${dir:-code/sheepfold} && scripts/update.sh'"
