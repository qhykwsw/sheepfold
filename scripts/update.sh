#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
git pull --ff-only
if [ -d private/.git ]; then git -C private pull --ff-only; fi
pnpm install --frozen-lockfile
pnpm app:up
pnpm db:seed
# unit 文件改了要重新装才生效；不知道在跑哪个版本时也重装，装的时候会重启，没有代价
running=$(cat .agent-runner-rev 2>/dev/null || true)
if [ -z "$running" ] || ! git cat-file -e "$running^{commit}" 2>/dev/null; then
  scripts/agent-runner.sh install
elif ! git diff --quiet "$running" HEAD -- deploy/systemd; then
  scripts/agent-runner.sh install
elif ! git diff --quiet "$running" HEAD -- apps/agent-runner packages pnpm-lock.yaml; then
  scripts/agent-runner.sh restart
fi

if [ -x private/update.sh ]; then private/update.sh; fi

# 不整个 source .env：它不是 shell 脚本，带空格的值会被当成命令
env_value() {
  sed -n "s/^$1=//p" .env 2>/dev/null | tail -n 1 |
    sed -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"
}
demo_database_url=$(env_value DEMO_DATABASE_URL)
deploy_hooks=$(env_value VERCEL_DEPLOY_HOOKS)

if [ -n "$demo_database_url" ]; then
  echo "迁移演示库"
  DATABASE_URL="$demo_database_url" pnpm db:migrate
fi

# 钩子地址是凭证，经标准输入交给 curl，不出现在命令行参数里
if [ -n "$deploy_hooks" ]; then
  set -f
  index=0
  failed=0
  for hook in $deploy_hooks; do
    index=$((index + 1))
    if printf 'url = "%s"\n' "$hook" | curl -fsSg -X POST -o /dev/null --max-time 30 -K -; then
      echo "已触发第 $index 个 Vercel 部署钩子"
    else
      echo "第 $index 个 Vercel 部署钩子调用失败" >&2
      failed=1
    fi
  done
  set +f
  [ "$failed" -eq 0 ] || exit 1
fi
