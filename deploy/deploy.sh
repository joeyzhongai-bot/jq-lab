#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
ENV_FILE="$SCRIPT_DIR/.env.deploy"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "未找到 $ENV_FILE，请先复制 deploy/.env.deploy.example 为 deploy/.env.deploy 并填写服务器配置。"
  exit 1
fi

# shellcheck disable=SC1090
source "$ENV_FILE"

cd "$PROJECT_DIR"
echo "1/3 开始构建静态站点..."
npm run build

echo "2/3 校验构建输出（检查零境外 CDN 依赖）..."
if grep -rnE "fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net|youtube\.com" dist/; then
  echo "警告：检测到潜在境外资源引用，请排查后再上线。"
  exit 1
fi

echo "3/3 通过 rsync 增量同步 dist/ 到 ${DEPLOY_USER}@${DEPLOY_HOST}:${DEPLOY_PATH}..."
rsync -avz --delete -e "ssh -p ${DEPLOY_PORT:-22}" dist/ "${DEPLOY_USER}@${DEPLOY_HOST}:${DEPLOY_PATH}/"

echo "发布完成。"
