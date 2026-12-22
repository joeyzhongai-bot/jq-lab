#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
case "${1:-}" in
  "") npm run release; exit 0 ;;
  --upload) ;;
  *) printf '%s\n' "默认仅本地打包。显式加 --upload 只上传压缩包和校验文件。" >&2; exit 2 ;;
esac
[[ -f deploy/.env.deploy ]] || { printf '%s\n' '请先配置 deploy/.env.deploy。' >&2; exit 1; }
# shellcheck disable=SC1091
source deploy/.env.deploy
[[ "${DEPLOY_HOST:-}" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]+$ && "${DEPLOY_USER:-}" =~ ^[a-z_][a-z0-9_-]*$ &&
   "${DEPLOY_PORT:-22}" =~ ^[0-9]{1,5}$ && "${DEPLOY_PATH:-}" =~ ^/[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$ &&
   "$DEPLOY_PATH" != *..* && "$DEPLOY_HOST" != lab.example.org ]] || { printf '%s\n' '请核对部署参数。' >&2; exit 1; }
npm run release
npm run test:release
artifact="$(cat release/current.txt)"
[[ "$artifact" =~ ^jinqiu-lab-[0-9a-f]{12}\.tar\.gz$ ]] || exit 1
rsync --ignore-existing -av -e "ssh -p ${DEPLOY_PORT:-22}" "release/$artifact" "release/$artifact.sha256" "${DEPLOY_USER}@${DEPLOY_HOST}:${DEPLOY_PATH}/"
printf '%s\n' '上传完毕。尚未切换线上服务。'
