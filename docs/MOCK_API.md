# 云端 Mock 接口说明（Apifox）

前端通过 `src/services/flowApi.js` 直接调用 Apifox 云端 Mock，浏览器直连，不需要后端代理。

- **Base URL**：`https://m1.apifoxmock.com/m1/9057171-8870590-default`
- **超时**：GET / POST 单次请求均为 15 秒（`flowApi.js` 的 `requestJsonOnce`）；瞬时网络故障最多重试 3 次
- **联调方式**：三维预览页加 `?source=mock`。本地预览用 history 路由：`/visualization?case=0415&field=surfacePressure&source=mock`；GitHub Pages 用哈希路由，参数要写在 `#` 后面：`/#/visualization?case=0415&field=surfacePressure&source=mock`（写错位置不会生效，页面会照常走静态数据）。
- **切换来源会重新取数**：哈希路由下改 `?source=mock` 是同页路由切换，页面会重新请求云端并刷新来源徽标。改之前（2026-12-05 之前）这里有 bug，切换后仍显示上一份静态数据，会让「没请求云端」看起来像「本地静态」，验收假通过，已修复。
- **验收方式**：`node scripts/browser-check.mjs [baseUrl]`。脚本会用真实浏览器探测站点的路由形态再拼地址，并检查「切换来源后重新取数并更新来源标记」。本地要测哈希模式：`VITE_ROUTER_MODE=hash npm run build && npm run preview`。

---

## GET /pipe/data

查询某个案例、某个物理场的点云数据。

### 请求

```
GET /pipe/data?caseId={caseId}&dataType={dataType}
```

| 参数 | 取值 | 说明 |
| --- | --- | --- |
| `caseId` | `0415` / `0577` / `0072` | 案例编号 |
| `dataType` | `surface-pressure` / `volume-speed` | 物理场类型 |

`dataType` 与前端字段名的映射在 `src/services/flowApi.js` 的 `FIELD_DATA_TYPES`：

| `dataType` | 前端字段 | 单位 |
| --- | --- | --- |
| `surface-pressure` | `surfacePressure` | kPa |
| `volume-speed` | `speed` | m/s |

### 成功响应

```json
{
  "caseId": "0415",
  "layer": "reference",
  "coordinateUnit": "m",
  "source": "Mock模拟流场数据",
  "positions": [0, 0, 0, 0.5, 0, 0, 1, 0, 0],
  "fields": {
    "surfacePressure": { "unit": "kPa", "values": [101.3, 100.2, 99.1] },
    "speed": { "unit": "m/s", "values": [2.2, 2.5, 2.8] }
  }
}
```

字段约束（前端 `normalizePointData` 会逐条校验，不满足就回退静态数据）：

- `caseId` 必须与请求一致，`layer` 必须是 `reference`，`coordinateUnit` 必须是 `m`，`source` 非空。
- `positions` 是扁平数组，每点 3 个坐标（X/Y/Z），长度必须是 `3 × 点数`，全部为有限数。
- `fields.<field>.unit` 必须与上表单位一致。
- `fields.<field>.values` 长度必须等于点数，全部为有限数。

### 失败响应

Apifox Mock 用 **HTTP 200 + `{ msg }`** 承载业务错误，例如：

```json
{ "msg": "参数错误，请检查caseId,data Type" }
```

前端 `flowApi.js` 会识别这类响应并抛出 `MockRequestError`（`kind: 'business'`），而不是当作数据继续渲染。`caseId` 不存在、`dataType` 不支持、缺参数都走这一分支。

不存在的路由返回 HTTP 404，响应体形如：

```json
{ "apifoxError": { "code": 404, "message": "不存在接口：GET /xxx" } }
```

### 当前实现状态（2026-12-02 实测）

- 6 种组合（三案例 × 两类型）均返回 HTTP 200 且结构合规，校验通过。
- **但点数均为 3**，坐标是一条直线（`[0,0,0] → [0.5,0,0] → [1,0,0]`），属于占位样例，不是真实 CFD 点云。渲染出来只有一条线。
- 本地静态 JSON 有 1024（近壁面压力）/ 2048（体积压力、体积速度）点真实数据。

因此前端把点数低于 100 的云端响应标记为「占位样例」，并在画布右上角显示警告。**云端点云补齐真实数据前，三维联调不算通过。**

---

## POST /submit-task

提交仿真任务。

### 请求

```json
{
  "caseId": "0415",
  "presetId": "demo",
  "parameters": { "inletSpeed": 10 },
  "view": {
    "field": "surfacePressure",
    "layer": "reference",
    "quality": "balanced",
    "palette": "viridis"
  }
}
```

### 成功响应

```json
{ "msg": "mock测试成功", "taskId": "T20261121001" }
```

前端只依赖 `taskId` 字段；缺失时按失败处理（`kind: 'shape'`）。

### 失败响应

当前 Mock **没有业务失败分支**：空请求体 `{}` 同样返回上面的成功响应，`taskId` 是固定值。网络断开、超时、非 2xx 状态由前端捕获。

---

## 任务状态查询：当前不支持

Mock 上**没有**任务状态查询接口。已探测 22 个候选路径（`GET/POST` × `task-status`、`task/status`、`tasks/{taskId}`、`task-info`、`get-task`、`query-task`、`progress`、`status`、`pipe/task`、`simulation/status` 等），全部返回：

```
HTTP 404  {"apifoxError":{"code":404,"message":"不存在接口：GET /xxx"}}
```

因此前端**不实现**任务进度轮询——没有契约可依，自造一个只会拿到 404。等 Mock 组补出状态查询接口后，再在 `flowApi.js` 增加 `getTaskStatus()` 并在 `demoCaseService.js` 里接入轮询。

`test/mock-contract.test.js` 中的 `the Mock exposes no task-status endpoint` 用例把这个现状钉住了：该接口一旦变为可用，用例会失败，提醒同步更新前端实现。

---

## 验收测试

`test/mock-contract.test.js` 把上面的约定固化成可复跑的用例。默认跳过（离线用例仍会跑）：

```bash
# 只跑离线用例
node --test test/mock-contract.test.js

# 连真实 Mock 跑完整契约验收
FLOWVIZ_MOCK_BASE_URL=https://m1.apifoxmock.com/m1/9057171-8870590-default \
  node --test test/mock-contract.test.js
```

联调模式下预期结果：**结构校验用例全绿，点数用例 6 个全红**（当前是占位样例）。点数用例转绿即表示 Mock 组已补上真实点云。

---

## 数据来源标识

三维预览页画布右上角会显示当前数据的来源，三种状态：

| 徽标 | 含义 |
| --- | --- |
| `云端 Mock` | 请求命中 Apifox 且返回成功；点数不足 100 时额外显示「占位样例」警告 |
| `本地静态 JSON` | 未加 `?source=mock` 时的默认来源 |
| `本地静态 JSON` + 橙色回退说明 | 加了 `?source=mock` 但云端请求失败，已回退静态数据，并显示失败原因 |

这条徽标是为了满足验收清单里「不能把静态回退误认为云端成功」的要求。

---

## 错误码

| 类别 | 触发条件 | 前端表现 |
| --- | --- | --- |
| `network` | fetch 本身失败（断网、DNS、CORS） | 回退静态数据并显示原因 |
| `timeout` | 超过 15 秒 | 同上，提示「请求超时」 |
| `http` | 响应状态非 2xx（含 404） | 同上 |
| `business` | HTTP 200 但响应体只有 `msg`（Apifox 业务错误） | 同上 |
| `shape` | 响应不是合法 JSON，或缺少 `taskId` / 数据结构校验不通过 | 同上 |

## 网络抖动与重试

云端 Mock 偶发 `ERR_CONNECTION_CLOSED` / `ECONNRESET`，属于瞬时故障而不是接口问题。`flowApi.js` 的 `requestJson` 对 `network` 类错误最多重试 3 次（间隔 600ms、1200ms）；`timeout`、`http`、`business`、`shape` 不重试，直接抛出。

如果三次都失败，页面会显示「云端失败已回退本地静态数据（network: ...）」——这是预期行为，不是 bug。

验收时若看到回退提示，先重跑一次确认是抖动还是接口真的不通。
