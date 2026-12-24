#!/bin/sh
# 把本机备份目录同步到另一台机器（在宿主机 crontab 中每天 03:30 执行）
# 用法：BACKUP_REMOTE="backup@192.168.1.20:/data/backups/zhisu/" sh deploy/backup-copy-remote.sh
set -eu

LOCAL_DIR="${BACKUP_LOCAL_DIR:-$(cd "$(dirname "$0")" && pwd)/backups}"
REMOTE="${BACKUP_REMOTE:-}"

if [ -z "$REMOTE" ]; then
  echo "未配置 BACKUP_REMOTE，跳过异机拷贝。"
  echo "示例： BACKUP_REMOTE=backup@192.168.1.20:/data/backups/zhisu/ sh deploy/backup-copy-remote.sh"
  exit 0
fi

echo "[$(date '+%F %T')] 拷贝备份到异机：${REMOTE}"
rsync -az --delete --include='*.sql.gz' --exclude='*' "${LOCAL_DIR}/" "${REMOTE}"
echo "[$(date '+%F %T')] 异机拷贝完成"