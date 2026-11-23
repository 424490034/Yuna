# 下载中心 API 版本与兼容策略

> 适用任务：`DC-MIG-119` API 版本与兼容策略。
> 适用范围：Headless HTTP API `/api`、MDXP 协议、下载 CLI、插件清单与浏览器扩展桥接。
> 不在范围：桌面渲染进程与主进程之间的内部接口、Web UI 内部脚本、数据目录结构版本。

本文是自发布之日起生效的策略承诺，不追溯修改已经发布的接口行为。当前接口的实际能力以 [`docs/openapi/headless-server.yaml`](./openapi/headless-server.yaml) 与 [`docs/headless-server.md`](./headless-server.md) 第 3 节为准。

## 1. 当前版本状态

- Headless HTTP API 使用无版本前缀的 `/api`，当前视为 **v1**。
- 当前不提供 `/api/v1` 别名；未来若增加，必须与 `/api` 保持同一行为，不得改变现有路径。
- OpenAPI 的 `info.version` 为 `1.0.0`，表示 API 契约版本为 v1。
- 应用版本（`package.json`、安装包、Docker 镜像标签）与 API 版本相互独立，不能互相替代。

| 契约 | 版本标识 | 当前值 | 变更载体 |
| --- | --- | --- | --- |
| Headless HTTP API | URL 前缀 / OpenAPI `info.version` | `/api`（v1）/ `1.0.0` | 新路径、OpenAPI 版本号 |
| MDXP | `yuna/initialize` 返回的 `protocolVersion` | `1.0` | 协议版本号 |
| 下载 CLI | npm 包语义化版本与 `CLI_VERSION` | 以 `tools/download-cli/package.json` 为准 | CLI 主版本 |
| 下载插件 | `plugin.json` 的 `apiVersion` 与 `engines.yuna` | `apiVersion: 2` | 新 `apiVersion` |
| 浏览器扩展桥 | `yuna-bridge.v1` / `protocolVersion: 1` | 1 | 新桥接协议版本 |
| 本地扩展 WS 桥 | 子协议 `yuna-download-bridge.v2` / 握手 `protocolVersion: 2` | 2 | 子协议名与握手版本 |

## 2. v1 兼容规则

### 2.1 允许的加法变更

以下变更视为向后兼容，可在 v1 内直接发布：

- 新增端点或新增可选请求头。
- 请求体新增可选字段；未提供时保持原有默认行为。
- 响应体新增字段；客户端必须忽略未知字段。
- 新增错误码；客户端必须把未知错误码按可读消息处理。
- 枚举新增取值；客户端必须把未知取值显示为未知状态，不得崩溃或误判为成功。
- 修复缺陷、调整日志、优化性能、修改错误提示文案。

### 2.2 破坏性变更

以下变更必须通过新的 API 主版本发布：

- 删除、重命名或移动已有路径、字段、请求头、错误码。
- 修改字段类型、必填性、层级或含义。
- 修改认证、鉴权、CSRF 或限流语义。
- 修改默认值导致既有客户端行为变化。
- 让既有客户端在正常输入下收到新的失败结果。

破坏性变更的落地方式：

- HTTP API：新增 `/api/v2`，与 v1 并行运行；不得原地改变 `/api` 语义。
- MDXP：提升 `protocolVersion`（例如 `2.0`），并在握手中返回；客户端必须校验主版本。
- 插件：提升清单 `apiVersion`，同时保留旧版本加载能力至兼容窗口结束。
- CLI：提升主版本，并在 CHANGELOG 中说明参数、退出码或远程协议变化。
- 扩展桥：提升 `yuna-bridge.vN` 与 `protocolVersion`。

### 2.3 客户端要求

- 解析响应时忽略未知字段，不依赖字段顺序。
- 遇到未知枚举值时不崩溃，按“未知”展示并保留原始值用于排障。
- 调用 MDXP 前先执行 `yuna/initialize`，校验返回的 `protocolVersion` 主版本。
- CLI 脚本按退出码判断结果，不解析未承诺的自然语言输出。
- 不在生产环境依赖未文档化的内部路由。

## 3. 弃用周期与公告

### 3.1 最短周期

- 弃用公告到实际移除之间，至少保留 **2 个次版本或 90 天，以较长者为准**。
- “次版本”指下载中心在 `CHANGELOG.md` 中发布的 MINOR 版本。
- 安全漏洞必须立即收紧时，可缩短周期，但必须在公告中说明原因、影响范围和替代方案。

### 3.2 谁公告

- 发布负责人（release owner）负责在发布前完成公告。
- 维护者负责同步 CHANGELOG、文档与 API 响应头。
- 部署方与集成方负责把公告转达给最终用户和自有客户端使用者。

### 3.3 如何公告

一次弃用必须同时落在以下位置：

1. `CHANGELOG.md` 的 `Deprecated` 小节，写明弃用对象、替代方案与计划移除版本。
2. 本文第 4 节的弃用清单，写明公告日期、最短保留期与移除条件。
3. OpenAPI 中被弃用的路径或参数标记 `deprecated: true`，并在 `description` 写明替代方案与预计移除时间。
4. GitHub Release 说明或等价发布公告。
5. 受影响端点在过渡期内返回 `Deprecation` 与 `Sunset` 响应头。

### 3.4 弃用清单

当前没有已公告的 API 弃用项。

| 公告日期 | 弃用对象 | 替代方案 | 计划移除 | 状态 |
| --- | --- | --- | --- | --- |
| 无 | 无 | 无 | 无 | 无 |

## 4. `Deprecation` 与 `Sunset` 响应头

过渡期内，被弃用的端点应返回以下响应头：

```http
HTTP/1.1 200 OK
Deprecation: @1798761600
Sunset: Fri, 31 Dec 2027 00:00:00 GMT
Link: </docs/api-versioning.md>; rel="deprecation"
Link: </api/v2/tasks>; rel="successor-version"
```

- `Deprecation`：建议使用 RFC 9745 的 `@<Unix 秒>` 形式表示弃用生效时间；兼容旧实现时可使用 `true`。
- `Sunset`：使用 RFC 8594 的 HTTP-date（IMF-fixdate），表示计划停止服务的时间。
- `Link`：使用 `rel="deprecation"` 指向说明文档，使用 `rel="successor-version"` 指向替代端点。
- 过渡期结束后，端点返回 `410 Gone`，并使用统一错误结构说明已停止服务。
- 当前服务端尚未发送这些响应头；新增弃用项时必须实现后再公告。

## 5. 旧客户端兼容窗口

| 契约 | 兼容窗口 | 窗口内承诺 |
| --- | --- | --- |
| HTTP API v1 | v2 正式可用后至少 12 个月 | 仅安全修复、严重缺陷修复与加法变更；不新增 v1 功能 |
| MDXP 1.0 | 2.0 正式可用后至少 12 个月 | 现有方法语义不变；新增能力只通过新版本或可选字段提供 |
| 插件 `apiVersion: 2` | 新 `apiVersion` 正式可用后至少 12 个月 | 旧插件继续加载；新能力不得强制旧插件升级 |
| CLI 主版本 | 新主版本发布后至少 12 个月 | 旧主版本保留安装与安全修复；不保证新功能回填 |
| 扩展桥 1 | 新桥接协议发布后至少 12 个月 | 已配对客户端可继续重连；不保证新能力可用 |

补充约束：

- 兼容窗口内不承诺跨大版本的数据目录、配置文件或备份归档互通；升级与回滚边界见 [`docs/download-center-operations.md`](./download-center-operations.md) 第 7 节与第 10 节。
- 超出窗口后，旧客户端应升级；服务端不保证继续接受旧协议。
- 安全修复可以要求客户端升级，但必须给出明确的失败原因与升级路径。

## 6. 契约边界

| 接口 | 边界 | 稳定性 |
| --- | --- | --- |
| Headless `/api` | 对外 HTTP 契约，由 OpenAPI 描述 | 按本文 v1 策略维护 |
| MDXP `/mdxp` | 任务管理子集；固定方法名；未知方法返回 `-32601` | 按 `protocolVersion` 主版本维护 |
| 下载 CLI | 本机模式依赖桌面 nodeServer 路由子集；远程模式依赖 MDXP | 按 CLI 主版本维护 |
| 插件清单与命令 | 仅 Yuna 自有生态；`apiVersion: 2`；`engines.yuna` 使用 SemVer 范围 | 按 `apiVersion` 维护 |
| 浏览器扩展 | 原生消息主机 `com.yuna.download_host`；远程使用 `yuna-bridge.v1` 安全桥；本地使用 `yuna-download-bridge.v2` MBP1 安全桥 | 按桥接协议版本维护 |
| 桌面 nodeServer | 渲染进程、主进程与随包 CLI 的内部接口 | 不承诺跨应用版本兼容 |
| Web UI | 面向浏览器的页面实现 | 不属于 API 契约 |

边界说明：

- MDXP 不提供其他下载器生态的方法别名或兼容模式。
- 插件不支持外部插件格式；未声明 `engines.yuna` 或声明其他引擎的清单会被拒绝。
- 浏览器扩展不加载外部插件、不复用外部扩展 ID 白名单。
- 桌面 nodeServer 的路由可能随桌面版本调整；CLI 本机模式应与同版本应用组合使用，跨版本组合不承诺可用。

## 7. OpenAPI 版本字段与变更记录

### 7.1 `info.version` 规则

`info.version` 使用语义化版本，只描述契约层变化：

- 主版本：对应 `/api/vN` 主版本；v2 必须使用新的规范文件（如 `docs/openapi/headless-server-v2.yaml`）。
- 次版本：向后兼容的新增端点、可选字段、响应字段或错误码。
- 补丁版本：文档修正、示例修正，不改变线上行为。

不要用应用版本替换 `info.version`，也不要在未改变契约时随意提升主版本。同一版本尚未正式发布时的文档补充不单独升版；发布后的纯文档修正按补丁版本递增。

v2 规范中的 `operationId` 必须与 v1 不重复（例如追加 `V2` 后缀）。当前 `pnpm run docs:openapi:check` 会对 `docs/openapi/` 下所有规范统一校验 `operationId` 唯一性，重复会导致校验失败。

### 7.2 变更流程

1. 修改接口实现与 OpenAPI 规范。
2. 同步更新 [`docs/headless-server.md`](./headless-server.md) 第 3 节的路径表与说明。
3. 运行 `pnpm run docs:openapi:check`，确认结构、`operationId`、路径参数与 `$ref` 校验通过。
4. 在本文第 7.3 节记录变更，并在 `CHANGELOG.md` 记录用户可见影响。
5. 若为弃用，按第 3 节完成公告与响应头。

### 7.3 契约变更记录

| 日期 | API 版本 | 类型 | 变更 | 兼容性 |
| --- | --- | --- | --- | --- |
| 2026-11-18 | 1.0.0 | 文档 | 建立 API 版本、弃用与兼容策略；OpenAPI 补充版本说明；接口未变 | 兼容 |
| 2026-11-18 | 1.0.0 | 文档 | 新增 [`docs/api-error-codes.md`](./api-error-codes.md)，登记稳定错误码、限流/幂等/分页契约与重试建议；接口未变 | 兼容 |

## 8. 相关文档

- 机器可读契约：[`docs/openapi/headless-server.yaml`](./openapi/headless-server.yaml)
- 稳定错误码与重试建议：[`docs/api-error-codes.md`](./api-error-codes.md)
- Headless 接口、环境变量与安全模型：[`docs/headless-server.md`](./headless-server.md)
- 安装、升级、回滚与数据兼容：[`docs/download-center-operations.md`](./download-center-operations.md)
- 常见问题与排障：[`docs/download-center-faq.md`](./download-center-faq.md)
- 插件清单与 SDK：[`docs/download-plugins-sdk.md`](./download-plugins-sdk.md)
- CLI 版本策略与退出码：[`tools/download-cli/README.md`](../tools/download-cli/README.md)
