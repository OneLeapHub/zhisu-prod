# API 契约文档 — 智塑云 · 注塑车间生产管理系统

| 项目 | 内容 |
|---|---|
| 产品名称 | 智塑云 · 注塑车间生产管理系统 |
| 文档版本 | V1.0 |
| 编制日期 | 2026-12-24 |
| 接口风格 | RESTful JSON，全站 HTTPS |
| Base URL | `https://<domain>/api/v1`（本地开发：`http://localhost:8080/api/v1`，Vite 代理 `/api`） |
| 接口文档生成 | OpenAPI 3.0（springdoc-openapi），在线地址 `/v3/api-docs`、`/swagger-ui.html` |
| 认证方式 | `Authorization: Bearer <JWT>`（登录接口除外） |

---

## 1. 通用约定

### 1.1 请求约定

| 项目 | 约定 |
|---|---|
| 编码 | UTF-8 |
| 请求体 | `Content-Type: application/json`（文件上传为 `multipart/form-data`） |
| 认证头 | `Authorization: Bearer <token>` |
| 分页参数 | `page`（从 1 开始，默认 1）、`size`（默认 20，最大 100） |
| 日期格式 | `yyyy-MM-dd`；月份 `yyyy-MM`；日期时间 `yyyy-MM-dd HH:mm:ss` |
| 幂等 | `POST /work-orders/{orderNo}/start|finish` 等状态操作按状态校验；同步接口按业务唯一键 upsert |

### 1.2 统一响应结构

成功：

```json
{
  "code": "OK",
  "message": "success",
  "data": {},
  "timestamp": "2026-12-24T10:00:00+08:00"
}
```

失败：

```json
{
  "code": "ORDER_LOCKED",
  "message": "完工工单已锁定，不支持编辑",
  "data": null,
  "timestamp": "2026-12-24T10:00:00+08:00"
}
```

分页数据 `data` 结构：

```json
{
  "list": [],
  "total": 0,
  "page": 1,
  "size": 20
}
```

### 1.3 状态码与错误码

| HTTP 状态 | 错误码示例 | 说明 |
|---|---|---|
| 200 | `OK` | 成功 |
| 400 | `VALIDATION_ERROR`、`AUTH-001`、`ORDER-004`、`QTY-001`、`PLAN-007`、`ATT-003`、`WL-002` | 参数/业务校验失败 |
| 401 | `UNAUTHORIZED`、`AUTH-401` | 未登录、密码错误、Token 失效 |
| 403 | `FORBIDDEN`、`AUTH-403` | 角色越权 / 飞书账号未匹配本地用户 |
| 404 | `NOT_FOUND`、`PLAN-404`、`ORDER-404` | 资源不存在 |
| 409 | `ORDER_LOCKED`、`ORDER_DUPLICATE`、`VERSION_CONFLICT` | 完工锁定、工单号重复、乐观锁冲突 |
| 429 | `RATE_LIMITED` | 请求过于频繁 |
| 500 | `INTERNAL_ERROR` | 服务端异常 |

### 1.4 角色与权限标识

| 角色 | roleCode | 权限说明 |
|---|---|---|
| 车间主管 | `SUPERVISOR` | 编制计划、发布/撤销计划、数量变更；报表只读；工单、报工记录、考勤维护与同步；档案可同步 |
| 车间统计 | `STAT` | 工单 CRUD/开工/完工；报表编辑/发布；考勤维护；开工记录维护；计划/档案只读 |

> 标注 `[主管]`、`[统计]`、`[已登录]`、`[公开]` 的接口分别要求对应角色或登录状态。

---

## 2. 认证与用户（Auth / Users）

### 2.1 获取飞书授权地址

`GET /auth/feishu/authorize-url` `[公开]`

响应 `data`：

```json
{ "authorizeUrl": "https://open.feishu.cn/open-apis/authen/v1/authorize?app_id=...&redirect_uri=...&state=..." }
```

### 2.2 飞书登录

`POST /auth/feishu/login` `[公开]`

请求：

```json
{ "code": "飞书OAuth授权码", "state": "可选" }
```

响应 `data`：

```json
{
  "token": "eyJhbGciOiJIUzI1NiJ9...",
  "expiresIn": 43200,
  "user": { "id": 1, "username": "zhangwei", "displayName": "张伟", "roleCode": "SUPERVISOR", "avatar": "张" }
}
```

错误：`AUTH-403 未匹配本地账号，请联系管理员开通`。

### 2.3 本地账号密码登录（兜底）

`POST /auth/local/login` `[公开]`

请求：

```json
{ "username": "zhangwei", "password": "123456" }
```

响应同 2.2。错误：`AUTH-001 请输入账号和密码`、`AUTH-401 账号或密码不正确`。

### 2.4 当前用户

`GET /auth/me` `[已登录]`

响应 `data`：

```json
{ "id": 1, "username": "zhangwei", "displayName": "张伟", "roleCode": "SUPERVISOR", "roleLabel": "车间主管", "avatar": "张" }
```

### 2.5 退出登录

`POST /auth/logout` `[已登录]`（服务端可忽略，前端清除本地 Token；如启用黑名单则加入黑名单）

### 2.6 用户管理（预留）

- `GET /users?page=&size=&keyword=` `[主管]`：用户分页列表。
- `PUT /users/{id}/role` `[主管]`：调整本地角色，请求 `{ "roleCode": "STAT" }`。

---

## 3. 系统与首屏

### 3.1 健康检查

`GET /health` `[公开]`

```json
{ "status": "UP", "service": "zhisu-production-mgmt", "time": "2026-12-24 10:00:00" }
```

### 3.2 首屏聚合

`GET /bootstrap` `[已登录]`

响应 `data`：

| 字段 | 类型 | 说明 |
|---|---|---|
| `today` | string | 业务日期 |
| `month` | string | 考勤月份 |
| `serverTime` | string | 服务器时间 |
| `archives` | object | `{ person:[], packaging:[], product:[], equipment:[] }` |
| `archiveSyncAt` | datetime | 档案同步时间 |
| `planWorkOrders` | array | 可排产工单池 |
| `planWorkOrderSyncAt` | datetime | 可排产工单池同步时间 |
| `productionPlans` | array | 已发布生产计划 |
| `workOrders` | array | 全部工单 |
| `workOrderSyncAt` | datetime | 工单同步时间 |
| `report` | object | 当前角色报表：`rows, updatedAt, publishedAt, publishedBy, dirty, history` |
| `attendance` | object | `{ data, standardHours, savedAt, feishuLastSync }` |
| `workLogs` | object | `{ byDate, savedAt }` |

---

## 4. 基础档案（Archives）

### 4.1 查询档案列表

`GET /archives/{type}?keyword=&status=&page=&size=` `[已登录]`

- `type`：`person` / `packaging` / `product` / `equipment`
- 响应 `data`：`PageResult<ArchiveRecord>`

`ArchiveRecord`：

```json
{
  "id": 1,
  "archiveType": "person",
  "code": "EMP001",
  "name": "陈建国",
  "status": "在岗",
  "payload": {
    "position": "车间主管", "workshop": "注塑一部", "team": "管理组",
    "shift": "长白班", "rest": "固定周日休", "group": "mgmt",
    "changes": [{ "at": "2026-12-18 16:05", "by": "刘美玲", "field": "休息制度", "before": "月休2天", "after": "固定周日休" }]
  },
  "syncedAt": "2026-12-23 16:34:00"
}
```

### 4.2 查询档案详情

`GET /archives/{type}/{code}` `[已登录]`

响应 `data`：单条 `ArchiveRecord`。错误：`404 ARCHIVE_NOT_FOUND`。

### 4.3 同步档案

`POST /archives/sync` `[主管]/[统计]`

请求体：`{}`

响应 `data`：

```json
{ "syncedAt": "2026-12-24 02:00:00", "syncLogId": 1001, "archives": { "person": [], "packaging": [], "product": [], "equipment": [] } }
```

> 调用金蝶 WebAPI 同步主数据并写 `sync_log`；失败时返回 `SYNC_FAILED`，本地旧数据保持可用。

---

## 5. 生产计划与编制计划（Production Plans / Plan Items）

### 5.1 查询生产计划

`GET /production-plans?date=&status=PUBLISHED&page=&size=` `[已登录]`

响应 `data`：`PageResult<ProductionPlan>`：

```json
{
  "id": 10,
  "planNo": "PL-20261222-001",
  "planDate": "2026-12-22",
  "status": "PUBLISHED",
  "versionNo": 1,
  "publishedAt": "2026-12-22 08:15:00",
  "publishedBy": "张伟",
  "items": [
    {
      "id": 101, "rowId": "pi_o7ee56q", "planId": 10,
      "workOrderNo": "WO-20261218-018", "machineNo": "40#", "machineState": "清机换料",
      "productName": "3.OA压力桶组件", "material": "ABS", "customer": "浙江恒通塑胶",
      "moldNo": "M-OA30-05", "process": "注塑成型", "sales": "周航",
      "reqQty": 500, "origQty": 500, "qty": 450,
      "planDate": "2026-12-22", "remark": "优先排产", "planStatus": "已发布",
      "qtyChanges": [
        { "id": 1, "planItemId": 101, "rowId": "pi_o7ee56q", "beforeQty": 500, "afterQty": 450,
          "origQty": 500, "reqQty": 500, "reason": "销售临时通知", "reasonOther": "",
          "basisType": "notifier", "notifier": "李经理", "note": "", "shotUrl": "",
          "changedBy": "张伟", "changedAt": "2026-12-23 16:31:00" }
      ]
    }
  ]
}
```

### 5.2 查询计划历史

`GET /production-plans/history?month=2026-12&page=&size=` `[已登录]`

响应 `data`：`PageResult<ProductionPlan>`（按 `planDate` 倒序，含已发布/已撤回）。

### 5.3 发布计划

`POST /production-plans` `[主管]`

请求：

```json
{
  "planDate": "2026-12-23",
  "items": [
    {
      "rowId": "pi_abc12345",
      "workOrderNo": "WO-20261223-007",
      "machineNo": "38#",
      "machineState": "待换模",
      "productName": "3.OA压力桶组件",
      "material": "ABS",
      "customer": "浙江恒通塑胶",
      "moldNo": "M-OA30-05",
      "process": "注塑成型",
      "sales": "周航",
      "reqQty": 3600,
      "qty": 3600,
      "remark": "客户加急，优先排产"
    }
  ]
}
```

响应 `data`：保存后的完整 `ProductionPlan`（新增/重发逻辑：同日已有 `PUBLISHED` 计划则复用 `planNo` 且 `versionNo+1`，否则生成新单号）。

校验错误：`PLAN-001` 日期格式错误、`PLAN-007` 计划为空、`PLAN-008` 存在未分配机台、`PLAN-004` 存在未登记机台状态的工单、`PLAN-002` 缺少工单号、`403 FORBIDDEN`（非主管）。

### 5.4 一键撤销今日计划

`POST /production-plans/revoke-today` `[主管]`

请求体：`{}`

响应 `data`：被撤销的计划对象（`status = "WITHDRAWN"`）。

错误：`404 PLAN-404 今日没有已发布的生产计划`。

### 5.5 数量变更

`POST /plan-items/{rowId}/qty-changes` `[主管]`

请求：

```json
{
  "newQty": 450,
  "reason": "销售临时通知",
  "reasonOther": "",
  "basisType": "notifier",
  "notifier": "李经理",
  "note": "客户临时减单",
  "shotUrl": ""
}
```

- `basisType = notifier` 时 `notifier` 必填；`basisType = shot` 时 `shotUrl` 必填（可先调用 `POST /files/screenshots` 上传获取 URL）。

响应 `data`：更新后的 `ProductionPlanItem`（`qty=450`，`qtyChanges` 追加一条记录）。

错误：`QTY-001` 数量须为大于 0 的整数、`QTY-002` 与当前数量相同、`QTY-003` 未选择原因、`QTY-004` 未填写具体原因、`QTY-005` 未填写通知人、`QTY-006` 未上传截图、`404` 计划/明细不存在或已撤销。

### 5.6 查询变更记录

`GET /plan-items/{rowId}/qty-changes?page=&size=` `[已登录]`

响应 `data`：`PageResult<PlanQtyChange>`。

### 5.7 查询可排产工单池

`GET /plan-work-orders?keyword=&startDate=&onlyUnplanned=false&page=&size=` `[已登录]`

响应 `data`：`PageResult<PlanWorkOrder>`，字段：`id, woNo, productName, material, finishedStatus, spec, qty, startDate, releaseDate, sales, customer, moldNo, process, cavities, remark, planRemark, syncedAt`。

### 5.8 同步可排产工单池

`POST /plan-work-orders/sync` `[已登录]`

请求体：`{}`

响应 `data`：

```json
{ "syncedAt": "2026-12-24 10:00:00", "syncLogId": 1002, "total": 8, "successCount": 8, "failCount": 0, "list": [] }
```

---

## 6. 工单 / 桶单（Work Orders）

### 6.1 查询工单列表

`GET /work-orders?scope=all&keyword=&status=&customer=&model=&page=&size=` `[统计]`

- `scope`：`all` 全部 / `active` 非已完工 / `completed` 已完工

响应 `data`：`PageResult<WorkOrder>`：

```json
{
  "id": 1, "orderNo": "WO-20261218-018", "customer": "浙江恒通塑胶",
  "moldNo": "M-OA30-05", "material": "ABS", "productName": "3.OA压力桶组件",
  "model": "K3", "process": "注塑成型", "sales": "周航",
  "orderDate": "2026-12-18", "reqQty": 500,
  "startDate": "2026-12-20", "finishDate": "2026-12-24",
  "doneQty": 210, "status": "生产中", "version": 0
}
```

### 6.2 新增工单

`POST /work-orders` `[统计]`

请求：

```json
{
  "orderNo": "WO-20261224-001", "customer": "浙江恒通塑胶", "moldNo": "M-OA30-05",
  "material": "ABS", "productName": "3.OA压力桶组件", "model": "K3",
  "process": "注塑成型", "sales": "周航", "orderDate": "2026-12-24",
  "reqQty": 500, "startDate": "2026-12-25", "finishDate": "2026-12-30", "doneQty": 0
}
```

响应 `data`：新建 `WorkOrder`。

错误：`ORDER-002` 工单号为空、`ORDER-003` 工单号格式错误、`409 ORDER_DUPLICATE` 工单号重复、`ORDER-004` 需求数量必须大于 0、`ORDER-005` 完成数量不能为负、`ORDER-006` 完工日期不能早于开工日期、`ORDER-007` 必填项缺失。

### 6.3 工单详情

`GET /work-orders/{orderNo}` `[统计]`

响应 `data`：`WorkOrder`。

### 6.4 编辑工单

`PUT /work-orders/{orderNo}` `[统计]`

请求体同新增（`orderNo` 以路径为准，可携带 `version` 做乐观锁）。响应 `data`：更新后 `WorkOrder`。

错误：`409 ORDER_LOCKED 完工工单已锁定，不支持编辑`、`409 VERSION_CONFLICT 数据已被他人修改，请刷新后重试`。

### 6.5 删除工单

`DELETE /work-orders/{orderNo}` `[统计]`

响应 `data`：`{ "orderNo": "WO-20261224-001", "deleted": true }`

错误：`409 ORDER_LOCKED 完工工单已锁定，不支持删除`。

### 6.6 开工

`POST /work-orders/{orderNo}/start` `[统计]`

请求体：`{}`

响应 `data`：更新后工单（`status = "生产中"`，必要时 `startDate = 业务日期`）。

错误：`409 ORDER_LOCKED` 已完工/重复操作。

### 6.7 完工

`POST /work-orders/{orderNo}/finish` `[统计]`

请求体：`{}`

响应 `data`：更新后工单（`status = "已完工"`，`finishDate = 业务日期`）。

错误：`409 ORDER_LOCKED 工单已完工，无需重复操作`。

### 6.8 同步工单

`POST /work-orders/sync` `[统计]`

请求体：`{}`

响应 `data`：

```json
{ "syncedAt": "2026-12-24 10:00:00", "syncLogId": 1003, "total": 14, "successCount": 14, "failCount": 0, "orders": [] }
```

---

## 7. 生产报表（Reports）

### 7.1 查询当前报表

`GET /reports/current?month=2026-12` `[已登录]`

响应 `data`：

```json
{
  "id": 1,
  "reportMonth": "2026-12",
  "rows": [
    {
      "rowKey": "r1", "machine": "38#", "state": "流水线", "operator": "张晨",
      "material": "硅胶", "product": "3.OSBS组件", "orderDate": "11/17",
      "orderQty": 2200, "planQty": 2200, "changeQty": -50, "changedQty": 2150,
      "changeCount": 1, "today": 286, "shift": "白班", "diffQty": 1864, "achievementRate": 13.3,
      "daily": { "1": 200, "2": 180 }
    }
  ],
  "updatedAt": "2026-12-24 10:00:00",
  "publishedAt": "2026-12-24 10:05:00",
  "publishedBy": "刘美玲",
  "dirty": false,
  "editable": true
}
```

> 主管角色仅返回最近一次 `PUBLISHED` 版本且 `editable=false`；统计角色返回 `DRAFT` 草稿且 `editable=true`。

### 7.2 保存报表草稿

`PUT /reports/current` `[统计]`

请求：

```json
{
  "reportMonth": "2026-12",
  "rows": [ { "rowKey": "r1", "machine": "38#", "state": "流水线", "operator": "张晨", "material": "硅胶", "product": "3.OSBS组件", "orderDate": "11/17", "orderQty": 2200, "today": 286, "shift": "白班", "daily": { "1": 200, "2": 180 } } ],
  "dirty": true
}
```

响应 `data`：`{ "id": 1, "updatedAt": "2026-12-24 10:00:00", "dirty": true }`

### 7.3 发布报表

`POST /reports/publish` `[统计]`

请求：

```json
{ "reportMonth": "2026-12", "rows": [ /* 同 7.2 rows */ ] }
```

响应 `data`：

```json
{ "id": 2, "reportMonth": "2026-12", "versionNo": 1, "publishedAt": "2026-12-24 10:05:00", "publishedBy": "刘美玲", "dirty": false, "rows": [] }
```

错误：`REPORT-002 报表数据为空，无法发布`。

### 7.4 刷新报表

`POST /reports/refresh` `[统计]`

请求体：`{ "reportMonth": "2026-12" }`

响应 `data`：`{ "updatedAt": "2026-12-24 10:00:00" }`（前端收到后回填开工记录并调用保存草稿）。

### 7.5 历史报表

`GET /reports/history?month=2026-12&page=&size=` `[已登录]`

响应 `data`：`PageResult<ReportHistoryItem>`：`{ id, reportMonth, versionNo, publishedAt, publishedBy, rowCount }`。

### 7.6 报表详情

`GET /reports/{id}` `[已登录]`

响应 `data`：指定版本完整报表（结构同 7.1）。

---

## 8. 考勤管理（Attendance）

### 8.1 查询月度考勤

`GET /attendance?month=2026-12` `[统计]`

响应 `data`：

```json
{
  "month": "2026-12",
  "data": {
    "mgmt": { "EMP001": { "2026-12-01": { "status": "present", "hours": 8, "report": 8, "remark": "", "orders": [], "manual": false } } },
    "worker": {}
  },
  "standardHours": { "mgmt": 8, "worker": 12 },
  "savedAt": "2026-12-24 10:00:00",
  "feishuLastSync": "2026-12-24 08:00:00"
}
```

### 8.2 保存月度考勤

`PUT /attendance` `[统计]`

请求：

```json
{
  "month": "2026-12",
  "data": { "mgmt": { "EMP001": { "2026-12-01": { "status": "present", "hours": 8, "report": 8, "remark": "", "orders": [], "manual": true } } }, "worker": {} },
  "standardHours": { "mgmt": 8, "worker": 12 }
}
```

响应 `data`：与 8.1 相同的最新快照（带 `savedAt`）。

错误：`ATT-001 考勤数据不能为空`。

### 8.3 调整标准工时

`PUT /attendance/standard-hours` `[统计]`

请求：

```json
{ "month": "2026-12", "groupCode": "worker", "standardHours": 12 }
```

响应 `data`：`{ "month": "2026-12", "groupCode": "worker", "standardHours": 12 }`

错误：`ATT-002 考勤组别不正确`、`ATT-003 标准工时须在 0–24 小时之间`。

### 8.4 同步飞书考勤/报工

`POST /attendance/sync-feishu` `[统计]`

请求体：`{}`

响应 `data`：`{ "lastSync": "2026-12-24 10:00:00", "syncLogId": 1004, "updatedCells": 12 }`

### 8.5 考勤明细资源（AttendanceCell）

- `GET /attendance-cells?month=&groupCode=&employeeCode=&date=&page=&size=` `[统计]`：分页查询单元格。
- `PUT /attendance-cells/batch` `[统计]`：批量保存单元格（供整月保存内部使用）。

### 8.6 考勤分组设置资源（AttendanceSetting）

- `GET /attendance-settings?month=2026-12` `[统计]`：查询分组标准工时与同步时间。
- `PUT /attendance-settings/{id}` `[统计]`：修改单条设置。

---

## 9. 开工记录（Work Logs）

### 9.1 查询某日开工记录

`GET /work-logs?date=2026-12-22` `[统计]`

响应 `data`：

```json
[
  { "id": 1, "workDate": "2026-12-22", "rowId": "wl001", "machineNo": "43#", "machineState": "待调机", "operatorName": "", "woNo": "WO-20261218-015", "started": false, "startTime": null }
]
```

### 9.2 保存某日开工记录

`PUT /work-logs/{date}` `[统计]`

请求：

```json
{
  "rows": [
    { "rowId": "wl001", "machineNo": "43#", "machineState": "待调机", "operatorName": "李明", "woNo": "WO-20261218-015", "started": true, "startTime": "08:10" }
  ]
}
```

响应 `data`：

```json
{ "savedAt": "2026-12-24 10:00:00", "rows": [ /* 保存后的当日记录 */ ] }
```

错误：`WL-001 日期格式必须为 yyyy-MM-dd`、`WL-002 开工记录不能为空`。

### 9.3 同步开工记录至报表

`POST /work-logs/{date}/sync-to-report` `[统计]`

请求体：`{}`

响应 `data`：`{ "syncedAt": "2026-12-24 10:00:00", "backfilledMachines": ["43#", "38#"], "missingMachines": [] }`

---

## 10. 系统设置、审计与同步日志

### 10.1 系统设置（SystemSetting）

- `GET /system-settings` `[已登录]`：返回键值列表（同步时间、最近保存时间等）。
- `PUT /system-settings/{key}` `[主管]`：更新配置，请求 `{ "settingValue": "..." }`。

### 10.2 审计日志（AuditLog）

`GET /audit-logs?action=&operatorName=&from=&to=&page=&size=` `[主管]`

响应 `data`：`PageResult<AuditLog>`，字段：`id, operatorId, operatorName, action, targetType, targetId, detail, ip, createdAt`。

### 10.3 同步日志（SyncLog）

`GET /sync-logs?syncType=&status=&from=&to=&page=&size=` `[主管]`

响应 `data`：`PageResult<SyncLog>`，字段：`id, syncType, triggerType, status, totalCount, successCount, failCount, message, startedAt, finishedAt`。

### 10.4 截图上传

`POST /files/screenshots` `[主管]`（`multipart/form-data`，字段 `file`，jpg/png/webp，≤ 2MB）

响应 `data`：`{ "url": "https://<domain>/files/screenshots/2026/12/xxx.png" }`

用于数量变更依据 `basisType = shot` 的 `shotUrl`。

---

## 11. 接口汇总表

| 模块 | 方法与路径 | 权限 | 说明 |
|---|---|---|---|
| 认证 | `GET /auth/feishu/authorize-url` | 公开 | 获取飞书授权地址 |
| 认证 | `POST /auth/feishu/login` | 公开 | 飞书登录 |
| 认证 | `POST /auth/local/login` | 公开 | 本地账号登录 |
| 认证 | `GET /auth/me` | 已登录 | 当前用户 |
| 用户 | `GET /users`、`PUT /users/{id}/role` | 主管 | 用户查询/角色调整 |
| 系统 | `GET /health` | 公开 | 健康检查 |
| 系统 | `GET /bootstrap` | 已登录 | 首屏聚合数据 |
| 档案 | `GET /archives/{type}`、`GET /archives/{type}/{code}` | 已登录 | 档案列表/详情 |
| 档案 | `POST /archives/sync` | 主管/统计 | 同步档案 |
| 计划 | `GET /production-plans`、`GET /production-plans/history` | 已登录 | 计划查询/历史 |
| 计划 | `POST /production-plans` | 主管 | 发布计划 |
| 计划 | `POST /production-plans/revoke-today` | 主管 | 撤销今日计划 |
| 计划 | `POST /plan-items/{rowId}/qty-changes`、`GET /plan-items/{rowId}/qty-changes` | 主管 / 已登录 | 数量变更/变更记录 |
| 可排产 | `GET /plan-work-orders`、`POST /plan-work-orders/sync` | 已登录 | 工单池查询/同步 |
| 工单 | `GET/POST /work-orders`、`GET/PUT/DELETE /work-orders/{orderNo}` | 统计 | 工单 CRUD |
| 工单 | `POST /work-orders/{orderNo}/start`、`/finish`、`POST /work-orders/sync` | 统计 | 开工/完工/同步 |
| 报表 | `GET/PUT /reports/current`、`POST /reports/publish`、`POST /reports/refresh` | 已登录/统计 | 报表查询、保存、发布、刷新 |
| 报表 | `GET /reports/history`、`GET /reports/{id}` | 已登录 | 历史报表 |
| 考勤 | `GET/PUT /attendance`、`PUT /attendance/standard-hours`、`POST /attendance/sync-feishu` | 统计 | 月考勤保存、标准工时、飞书同步 |
| 考勤 | `GET /attendance-cells`、`PUT /attendance-cells/batch`、`GET/PUT /attendance-settings` | 统计 | 单元格与设置资源 |
| 开工记录 | `GET /work-logs`、`PUT /work-logs/{date}`、`POST /work-logs/{date}/sync-to-report` | 统计 | 查询/保存/回填报表 |
| 设置 | `GET /system-settings`、`PUT /system-settings/{key}` | 已登录/主管 | 系统配置 |
| 审计 | `GET /audit-logs` | 主管 | 操作审计查询 |
| 同步 | `GET /sync-logs` | 主管 | 外部同步日志查询 |
| 文件 | `POST /files/screenshots` | 主管 | 数量变更截图上传 |

---

## 12. OpenAPI 生成说明

- 后端使用 `springdoc-openapi-starter-webmvc-ui`，通过 `@OpenAPIDefinition`、`@Tag`、`@Operation`、`@Schema` 注解生成文档；
- 暴露地址：
  - OpenAPI JSON：`https://<domain>/v3/api-docs`
  - Swagger UI：`https://<domain>/swagger-ui.html`（生产环境可通过配置关闭或加主管权限）
- 统一响应包装 `ApiResponse<T>` 通过 `OperationCustomizer` 泛型包装进 OpenAPI Schema；
- 前端可通过 OpenAPI 生成 TypeScript 类型（`openapi-typescript`）保持与接口契约同步。