# 智塑云 · 注塑车间生产管理系统

面向注塑车间的生产计划、生产报表、计件考勤与工单协同平台，已按目标技术选型完整重构。

## 技术栈

| 层级 | 技术选型 |
| --- | --- |
| 前端 | React 18 + TypeScript + Ant Design 5 + Vite 6 + ECharts + Axios |
| 后端 | Java 21 + Spring Boot 3.5 模块化单体 |
| 持久层 | MyBatis-Plus + Flyway（自动建表迁移） |
| 数据库 | MySQL 8+（`zhisu_prod`） |
| 定时任务 | Spring Scheduler + ShedLock（数据库锁） |
| 登录权限 | 飞书 OAuth 登录为主 + 本地账号密码兜底 + 角色权限（SUPERVISOR / STAT / ADMIN） |
| 外部集成 | 飞书、钉钉、金蝶云星空 WebAPI（环境变量配置） |
| 部署 | Docker Compose + Nginx（HTTPS、反向代理、托管前端） |
| 备份 | 每日 `mysqldump`，保留 30 天，支持 rsync 异机拷贝 |
| 监控 | Actuator + Prometheus + Grafana + Loki |
| 接口文档 | Swagger UI `/swagger-ui.html`，OpenAPI `/v3/api-docs` |

## 目录结构

```
backend/                      Spring Boot 后端（Java 21）
  src/main/java/com/zhisu/prod/
    auth archive order plan report attendance worklog system sync config seed
  src/main/resources/
    application.yml
    db/migration/V1__init_schema.sql    Flyway 建表脚本
    static/                             前端构建产物
    seed-data.json                      演示数据
  Dockerfile / pom.xml
frontend/                     React + TypeScript + Ant Design + Vite
  src/pages/                  登录、工作台、计划、排产、报表、报工、考勤、工单、档案
  vite.config.ts              构建输出到 backend/src/main/resources/static
deploy/
  nginx/conf.d/default.conf   HTTPS + 反向代理 + 前端托管
  init-certs.sh               生成测试自签名证书
  backup-mysql.sh             每日 mysqldump + 30 天清理
  backup-copy-remote.sh       异机 rsync 拷贝
docker-compose.yml            MySQL + backend + nginx + backup
docs/申报文档/                 交付申报文档（PRD / 技术方案 / 数据库 / API 契约 / 实体表）
.env.example
```

## 功能模块

- **登录**：飞书登录（主方式）+ 本地账号密码兜底；JWT 无状态认证，角色权限校验。
- **工作台**：今日排产、今日产量、在制工单、数量变更次数、近 7 日计划/实际趋势、工单状态分布。
- **生产计划**：按日期查看计划；主管可做带正负号的数量变更（留痕+历史）、撤销当日计划、导出 Excel。
- **排产编制**：同步可用工单 → 加入草稿 → 分配机台/机台状态/计划数量 → 发布（空机台拦截）。
- **生产报表**：月度 1–31 日产量表；计划数量按“同产品同用料”分组合计去重，变更数量取调整差额，变更后数量 = 计划 + 变更，差额 = 变更后 − 今日累积；草稿保存、发布归档、历史版本、变更历史、Excel 导出。
- **报工记录**：按日期维护机台、状态、作业者、工单号、开工状态/时间；可从当日计划带入机台；保存后同步至报表。
- **考勤管理**：月度员工每日考勤与工时、标准工时、异常统计（应报未报/工时不足/超额报工）、保存、同步飞书、Excel 导出。
- **工单管理**：查询、新增、编辑、删除、开工/完工流转；已完工锁定；金蝶工单同步。
- **基础档案**：人员/包装/产品/设备档案查询、详情与变更记录、同步、导出。

## 本地开发启动（Windows）

### 1. 配置 MySQL 环境变量

```powershell
$env:MYSQL_HOST="localhost"
$env:MYSQL_PORT="3306"
$env:MYSQL_DATABASE="zhisu_prod"
$env:MYSQL_USERNAME="root"
$env:MYSQL_PASSWORD="123456"
```

首次连接会自动创建 `zhisu_prod` 库，Flyway 自动建表，空库首次启动自动初始化演示数据。

### 2. 启动后端（IDEA 或命令行）

```powershell
cd backend
.\mvnw.cmd spring-boot:run
```

- 后端：http://localhost:8080
- 健康检查：http://localhost:8080/healthz
- 接口文档：http://localhost:8080/swagger-ui.html

### 3. 启动前端（VS Code 或命令行）

```powershell
cd frontend
npm install
npm run dev
```

前端：http://localhost:5173（Vite 已代理 `/api`、`/healthz` 到 8080）。

生产构建：`cd frontend && npm run build`，产物自动输出到 `backend/src/main/resources/static`，重启后端后访问 http://localhost:8080。

### 4. 演示账号

| 账号 | 密码 | 姓名 | 角色 |
| --- | --- | --- | --- |
| `zhangwei` | `123456` | 张伟 | 车间主管 SUPERVISOR |
| `liumeiling` | `123456` | 刘美玲 | 车间统计 STAT |
| `admin` | `123456` | 系统管理员 | ADMIN |

## Docker Compose + Nginx 部署（Linux）

```bash
cp .env.example .env
vi .env                      # 修改 MySQL、JWT、飞书/钉钉/金蝶配置
sh deploy/init-certs.sh      # 生成自签名证书，生产替换为正式证书
docker compose up -d --build
curl -k https://localhost/healthz
```

- 访问 `https://服务器IP`；Nginx 托管前端并代理 `/api/`、`/healthz`、`/actuator/`、`/swagger-ui/`。
- 集成中心沙箱：代码推送到 `main` 分支后，由集成中心通过 webhook 自动部署，无需手动执行上述命令。
- `backup` 容器立即备份一次并每 24 小时执行 `mysqldump` 到 `deploy/backups/`，自动删除 30 天前备份。
- 异机拷贝在宿主机配置 crontab（需 SSH 免密）：
  `30 3 * * * cd /opt/zhisu && BACKUP_REMOTE=backup@192.168.1.20:/data/backups/zhisu/ sh deploy/backup-copy-remote.sh`
- 恢复：`gunzip -c deploy/backups/zhisu_prod_YYYYMMDD_HHMMSS.sql.gz | mysql -h127.0.0.1 -uroot -p`

## 接口契约要点（`/api/v1`）

统一响应：`{"code":0,"message":"success","data":...,"timestamp":...}`。

- 认证：`POST /api/v1/auth/login`、`GET /api/v1/auth/me`、`GET /api/v1/auth/feishu/authorize-url`、`POST /api/v1/auth/feishu/callback`
- 健康检查：`GET /healthz`、`GET /api/v1/health`
- 工单：`GET/POST /api/v1/work-orders`、`GET /api/v1/work-orders/incremental?cursor=0&limit=100`（游标增量）、`PUT/DELETE /api/v1/work-orders/{id}`、`POST /{id}/start`、`POST /{id}/finish`、`POST /api/v1/work-orders/sync`；新增返回 `data.id`（数值主键）
- 生产计划：`GET /api/v1/production-plans?date=`、`POST /publish`、`POST /revoke-today`、`POST /by-date/{date}/items/{rowId}/qty-change`
- 可用工单：`GET/POST /api/v1/plan-work-orders`、`POST /sync`
- 报表：`GET /api/v1/reports/current`、`PUT /draft`、`POST /publish`、`GET /history`
- 报工：`GET/PUT /api/v1/work-logs?date=`、`POST /sync`
- 考勤：`GET /api/v1/attendance?month=`、`PUT /cells`、`PUT /std`、`POST /sync-feishu`、`GET /anomalies`
- 档案：`GET/POST /api/v1/archives`、`GET /{id}`、`POST /sync?type=person`

## 定时任务（ShedLock）

| 任务 | 默认调度 | 锁名称 |
| --- | --- | --- |
| 基础档案同步 | 每天 02:00 | `sync_archives` |
| 金蝶工单同步 | 每天 02:10 | `sync_work_orders` |
| 飞书考勤同步 | 每天 02:30 | `sync_attendance_feishu` |

外部凭证通过 `.env` / 环境变量注入；未配置飞书应用时，飞书登录按钮走本地兜底账号。

## 说明

- 申报文档位于 `docs/申报文档/01-05`，与本项目技术栈、数据库和 API 契约一致。
- 数量口径：需求数量固定不变；计划/变更数量为带正负号的调整差额；当前生效/变更后数量 = 需求数量 + 变更差额；剩余/差额 = 变更后的数量 − 今日累积。
