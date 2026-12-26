#!/usr/bin/env bash
# 开工包 C② 部署机脚本（webhook 触发时执行；手动重跑同样执行本脚本，回调幂等）
# 用法：在部署机的仓库目录执行  bash deploy/deploy-machine.sh [分支]
# 环境：HUB_CLIENT_SECRET 需在部署机环境变量或仓库根目录 .env 中（不要写进代码或提交）
set -u

BRANCH="${1:-${DEPLOY_BRANCH:-main}}"
SYSTEM_ID="injection-statistics-mes"
HUB_BASE="${HUB_BASE:-http://8.136.125.31:3100}"

# 凭据：优先环境变量，其次仓库根目录 .env（.env 已被 .gitignore 忽略）
if [ -z "${HUB_CLIENT_SECRET:-}" ] && [ -f .env ]; then
  HUB_CLIENT_SECRET="$(sed -n 's/^HUB_CLIENT_SECRET=//p' .env | tail -n1 | tr -d '\r"'"'")"
fi

fail() {
  # 任一前置步骤失败：同样两行回调，body 改成 failed + step + log 尾部摘要
  local step="$1"; shift
  local log
  log="$(printf '%s' "$*" | tail -c 800)"
  local token
  token="$(curl -s -X POST "$HUB_BASE/api/v1/integrations/token" \
    -H 'Content-Type: application/json' \
    -d "{\"client_id\":\"$SYSTEM_ID\",\"client_secret\":\"$HUB_CLIENT_SECRET\"}" \
    | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')"
  curl -s -X POST "$HUB_BASE/api/v1/integrations/$SYSTEM_ID/deploy-report" \
    -H "x-service-token: $token" \
    -H 'Content-Type: application/json' \
    -d "{\"commit\":\"${COMMIT:-}\",\"env\":\"sandbox\",\"result\":\"failed\",\"step\":\"$step\",\"log\":\"$log\"}" >/dev/null
  echo "[deploy] 失败于步骤 $step：$*" >&2
  exit 1
}

# 1. git fetch + git reset --hard 到目标分支 HEAD
git fetch origin "$BRANCH" 2>&1 | tail -n 20 || fail git-fetch "git fetch origin $BRANCH 失败"
git reset --hard "origin/$BRANCH" 2>&1 | tail -n 5 || fail git-reset "git reset --hard origin/$BRANCH 失败"
COMMIT="$(git rev-parse --short HEAD)"
echo "[deploy] 分支 $BRANCH -> commit $COMMIT"

# 2. 契约锚点自检：锚点落后则 exit 1，不部署
npm run check:hub 2>&1 | tail -n 20 || fail check:hub "check:hub 未通过（锚点落后或取不到平台 meta）"
CONTRACT_VERSION="$(node -p "require('./contracts/package.json').contractVersion" 2>/dev/null)"
[ -n "$CONTRACT_VERSION" ] || fail check:hub "读不到 contracts/package.json 的 contractVersion"

# 3. 构建镜像
docker compose build 2>&1 | tail -n 40 || fail build "docker compose build 失败"

# 4. 启动
docker compose up -d 2>&1 | tail -n 20 || fail up "docker compose up -d 失败"

# 5. 回调 deploy-report（成功）
TOKEN="$(curl -s -X POST "$HUB_BASE/api/v1/integrations/token" \
  -H 'Content-Type: application/json' \
  -d "{\"client_id\":\"$SYSTEM_ID\",\"client_secret\":\"$HUB_CLIENT_SECRET\"}" \
  | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')"
[ -n "$TOKEN" ] || fail token "换取服务令牌失败（检查 HUB_CLIENT_SECRET）"
HTTP="$(curl -s -o /tmp/deploy-report.out -w '%{http_code}' -X POST \
  "$HUB_BASE/api/v1/integrations/$SYSTEM_ID/deploy-report" \
  -H "x-service-token: $TOKEN" \
  -H 'Content-Type: application/json' \
  -d "{\"commit\":\"$COMMIT\",\"env\":\"sandbox\",\"contractVersion\":\"$CONTRACT_VERSION\",\"result\":\"success\"}")"
echo "[deploy] deploy-report HTTP $HTTP $(cat /tmp/deploy-report.out)"
case "$HTTP" in 2*) ;; *) fail deploy-report "deploy-report 返回 HTTP $HTTP";; esac
echo "[deploy] 完成：commit=$COMMIT contract=$CONTRACT_VERSION env=sandbox"
