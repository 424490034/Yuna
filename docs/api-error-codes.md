# 下载中心 API 错误码与重试契约

> 适用任务：`DC-MIG-099` API 契约与错误码。
> 适用范围：Headless HTTP API `/api`、远程扩展桥公开面 `/bridge`。
> 不在范围：MDXP JSON-RPC 错误对象、SSE 流内事件错误、桌面 nodeServer 内部接口。

本文记录服务端当前实际返回的稳定错误码，以及客户端应如何处理和重试。机器可读契约见 [`docs/openapi/headless-server.yaml`](./openapi/headless-server.yaml)，版本与兼容策略见 [`docs/api-versioning.md`](./api-versioning.md)，接口行为说明见 [`docs/headless-server.md`](./headless-server.md)。

## 1. 统一错误结构

除 SSE 事件流外，`/api` 与 `/bridge` 的非 2xx 响应统一为：

```json
{
  "error": {
    "code": "INVALID_QUERY",
    "message": "offset 必须为不小于 0 的整数"
  }
}
```

- `error.code`：稳定业务错误码，用于程序分支、监控聚合与告警。
- `error.message`：面向人的错误说明，可能包含具体参数值、GID、插件名等上下文，**不得作为程序分支依据**。
- 未匹配到路由时返回 `404 NOT_FOUND`。
- 请求体不是合法 JSON 时返回 `400 INVALID_JSON`。
- 未预期异常统一返回 `500 INTERNAL_ERROR`，响应不包含堆栈、令牌、密钥或内部路径。
- SSE 事件流内的错误通过事件数据中的 `code` 表达（例如 `STREAM_ERROR`），不使用上述 HTTP 错误对象。

## 2. HTTP 状态与重试总则

| 状态 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- |
| 400 | 请求参数、请求体或查询语法错误 | 修正请求后重试；不要原样自动重试 |
| 401 | 未认证、令牌无效、会话过期或第三方登录校验失败 | 重新认证或刷新令牌；不要自动重试 |
| 403 | 角色权限不足、CSRF 拒绝、来源不受信或资源权限不足 | 检查权限、同源与来源配置；不要自动重试 |
| 404 | 资源、路由或可选能力不存在 | 刷新资源列表或检查路径；不要自动重试 |
| 409 | 资源状态冲突、幂等冲突、重复任务或操作进行中 | 读取最新状态后由用户决定；不要原样自动重试 |
| 413 | 请求体超过服务端上限 | 缩小文件或调整 `YUNA_MAX_TORRENT_UPLOAD_BYTES`；不要原样重试 |
| 415 | 请求内容类型不受支持 | 更换 `Content-Type` 后重试 |
| 429 | 触发限流或临时锁定 | 按 `Retry-After` 等待后重试，见第 3 节 |
| 500 | 服务端内部错误 | 可指数退避重试；写操作必须携带幂等键 |
| 502 | 上游引擎、Tracker、LDAP、GeoIP 或远程媒体失败 | 可指数退避重试；持续失败时检查上游依赖 |
| 503 | 可选能力未启用、依赖未就绪或认证未配置 | 检查部署配置；能力未启用时不要重试 |
| 504 | 上游请求超时（LDAP、FFmpeg） | 可指数退避重试；持续失败时检查依赖与超时配置 |

通用要求：

- 写操作（创建、修改、删除、重试）只有在携带 `Idempotency-Key` 时才适合自动重试。
- 自动重试应使用指数退避并设置上限；不要对 4xx 除 429 外的响应原样重试。
- 监控与告警应按 `code` 聚合，避免依赖 `message` 文案。

## 3. 限流与 `Retry-After` 契约

限流作用于敏感入口，不是全局限流：

| 作用域 | 触发点 | 错误码 |
| --- | --- | --- |
| 登录 | 操作员令牌换会话、OIDC 登录/回调、LDAP 登录 | `RATE_LIMITED`、`RATE_LIMITED_LOCKED` |
| 设备配对 | `/api/auth/pair/request`、`/api/auth/pair/poll` | `RATE_LIMITED`、`RATE_LIMITED_LOCKED` |
| MDXP | `/mdxp` 命令入口 | `RATE_LIMITED`、`RATE_LIMITED_LOCKED` |
| 远程桥公开面 | `/bridge/nonce` | `RATE_LIMITED` |
| 远程桥配对码 | `/api/bridge/pairing/code` | `PAIRING_BUSY` |
| 插件命令 | 插件命令调用 | `PLUGIN_COMMAND_RATE_LIMITED` |

契约：

- 拒绝时返回 `429 Too Many Requests`。
- 由限流中间件覆盖的登录、设备配对与 MDXP 入口会返回 `Retry-After` 响应头，值为建议等待秒数，向上取整且最小为 `1`。
- `RATE_LIMITED` 表示窗口内请求次数超限；窗口滑出后可重试。
- `RATE_LIMITED_LOCKED` 表示连续业务失败达到阈值后的临时锁定；应等待 `Retry-After` 结束。
- `/bridge/nonce` 的 `RATE_LIMITED` 与 `/api/bridge/pairing/code` 的 `PAIRING_BUSY` 表示并发容量或待使用数量达到上限，当前不承诺 `Retry-After`，客户端应退避后重新查询状态。
- `PLUGIN_COMMAND_RATE_LIMITED` 表示插件命令调用频率超限，当前不承诺 `Retry-After`，客户端应退避后重试。
- 普通任务轮询（如 `GET /api/tasks`）不受敏感入口限流影响。
- 客户端不应自行缩短 `Retry-After`；没有该响应头时使用指数退避。

## 4. 幂等契约

`Idempotency-Key` 目前用于创建任务与原始种子上传：

| 规则 | 行为 |
| --- | --- |
| 请求头长度 | 最长 128 字符；超长返回 `400 INVALID_IDEMPOTENCY_KEY` |
| 作用域 | 按当前身份隔离，同一键在不同身份下互不影响 |
| 有效期 | 成功响应缓存 10 分钟 |
| 重放 | 同键且请求指纹相同，返回首次的 2xx 状态码与响应体，不重复创建 |
| 冲突 | 同键但请求内容不同，返回 `409 IDEMPOTENCY_CONFLICT` |
| 失败响应 | 非 2xx 响应不写入幂等缓存，可修正后重试 |

任务创建指纹为规范化后的 JSON 请求体；原始种子上传指纹为文件 SHA-256 摘要与查询元数据组合。

## 5. 分页契约

分页接口统一使用 `offset` 与 `limit`：

| 参数 | 规则 |
| --- | --- |
| `offset` | 非负整数，默认 `0` |
| `limit` | 正整数；默认值与上限按接口不同 |
| 非法值 | 返回 `400 INVALID_QUERY` |
| 响应 | 包含 `total` 与本次生效的 `offset`、`limit` |

补充约定：

- `GET /api/tasks` 与 `/api/tasks/events` 的上限由 `YUNA_MAX_TASK_QUERY` 控制，默认 `200`。
- `GET /api/history`、`GET /api/notifications` 的 `total` 表示当前筛选条件下的总数。
- 分页只保证本次请求的数据切面，不承诺跨请求的稳定排序；需要稳定遍历时按返回的任务或记录主键去重。
- `limit` 超过接口上限时返回 `400 INVALID_QUERY`，不会静默截断。

## 6. 错误码稳定性与版本兼容

- 新增错误码属于 v1 内允许的加法变更。
- 客户端遇到未知错误码时，必须按 `message` 展示通用失败，并按 HTTP 状态决定是否重试；不得崩溃或误判为成功。
- 删除、重命名错误码，或改变同一错误码的语义与状态码，属于破坏性变更，必须按 [`docs/api-versioning.md`](./api-versioning.md) 通过新 API 主版本发布。
- 错误码同时出现在 OpenAPI `components.schemas.Error` 与本文清单中；新增错误码时必须同步文档。

## 7. 错误码清单

以下状态码与错误码为当前实现实际返回的值。同一错误码在多个路由复用时语义保持一致。

### 7.1 通用、认证与用户

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 400 | `INVALID_JSON` | 请求体不是合法 JSON | 修正 JSON 后重试 |
| 400 | `INVALID_BODY` | 请求体字段类型或结构非法 | 修正字段后重试 |
| 400 | `INVALID_QUERY` | 查询或分页参数非法 | 修正查询参数后重试 |
| 401 | `UNAUTHORIZED` | 认证缺失、令牌无效或会话过期 | 重新认证；不要自动重试 |
| 403 | `PERMISSION_DENIED` | 角色或资源权限不足 | 检查权限；不要重试 |
| 403 | `CSRF_REJECTED` | Cookie 会话写请求未通过同源校验 | 使用同源请求或 Bearer 令牌 |
| 403 | `ACCOUNT_DISABLED` | 账号已被禁用 | 联系管理员 |
| 404 | `NOT_FOUND` | 路由不存在 | 检查路径；不要重试 |
| 404 | `SESSION_NOT_FOUND` | 会话不存在 | 重新登录 |
| 404 | `DEVICE_NOT_FOUND` | 设备不存在 | 刷新设备列表 |
| 404 | `USER_NOT_FOUND` | 用户不存在 | 刷新用户列表 |
| 400 | `INVALID_ROLE` | 角色取值非法或为空 | 使用服务端允许的角色 |
| 409 | `CANNOT_DISABLE_SELF` | 不能禁用当前登录账号 | 更换目标账号 |
| 500 | `INTERNAL_ERROR` | 未预期服务端异常 | 可退避重试；写操作带幂等键 |
| 503 | `AUTH_NOT_CONFIGURED` | 非保护绑定未配置访问令牌 | 部署方配置令牌；客户端不要重试 |
| 503 | `AUTH_UNAVAILABLE` | 认证运行时或会话服务未就绪 | 稍后重试 |
| 503 | `OPERATOR_TOKEN_NOT_CONFIGURED` | 操作员令牌未配置 | 部署方配置令牌；客户端不要重试 |

### 7.2 OIDC

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 404 | `OIDC_DISABLED` | OIDC 登录未启用 | 改用密码或令牌登录 |
| 401 | `OIDC_CALLBACK_ERROR` | OIDC 回调返回错误 | 重新发起登录 |
| 401 | `OIDC_CODE_MISSING` | 回调缺少授权码 | 重新发起登录 |
| 401 | `OIDC_STATE_INVALID` | state 校验失败或已过期 | 重新发起登录 |
| 401 | `OIDC_TOKEN_INVALID` | Token 端点响应无效 | 检查 OIDC 配置；重新登录 |
| 401 | `OIDC_TOKEN_HTTP_ERROR` | Token 端点返回 HTTP 错误 | 检查 OIDC 配置；稍后重试 |
| 401 | `OIDC_NETWORK_ERROR` | OIDC 网络请求失败 | 可退避重试 |
| 401 | `OIDC_CLIENT_AUTH_INVALID` | 客户端认证配置无效 | 检查 `private_key_jwt` 私钥与认证方式 |
| 401 | `OIDC_REFRESH_TOKEN_MISSING` | 会话缺少刷新令牌 | 重新登录；不要重试刷新 |
| 401 | `OIDC_REFRESH_INVALID` | 刷新响应缺少主体或令牌无效 | 重新登录 |
| 401 | `OIDC_REVOCATION_FAILED` | 登出时撤销刷新令牌失败 | 本地会话已撤销；可重新登录 |
| 502 | `OIDC_TLS_CERT_ERROR` | OIDC 服务端证书链校验失败 | 配置私有 CA；不要关闭校验 |
| 502 | `OIDC_TLS_HOSTNAME_MISMATCH` | OIDC 服务端证书域名不匹配 | 检查 issuer 主机与证书 SAN |
| 502 | `OIDC_TLS_CLIENT_CERT_ERROR` | mTLS 客户端证书未通过服务端校验 | 检查客户端证书、私钥与 IdP 信任 |
| 400 | `REFRESH_UNSUPPORTED` | 当前会话不是 OIDC，无法刷新 | 使用对应登录方式或重新登录 |
| 401 | `OIDC_USERINFO_SUBJECT` | UserInfo `sub` 与 ID Token 不匹配 | 检查 OIDC 配置；不要重试 |
| 401 | `OIDC_ID_TOKEN_INVALID` | ID Token 结构无效 | 重新发起登录 |
| 401 | `OIDC_ID_TOKEN_ALG` | ID Token 签名算法不被允许 | 检查 OIDC 配置 |
| 401 | `OIDC_ID_TOKEN_SIGNATURE` | ID Token 签名校验失败 | 检查 JWKS 与 OIDC 配置 |
| 401 | `OIDC_ID_TOKEN_ISSUER` | ID Token issuer 不匹配 | 检查 OIDC issuer 配置 |
| 401 | `OIDC_ID_TOKEN_SUBJECT` | ID Token subject 缺失或不匹配 | 检查 OIDC 配置 |
| 401 | `OIDC_ID_TOKEN_AUDIENCE` | ID Token audience 不匹配 | 检查 client ID 配置 |
| 401 | `OIDC_ID_TOKEN_AZP` | ID Token azp 不匹配 | 检查 client ID 配置 |
| 401 | `OIDC_ID_TOKEN_EXPIRED` | ID Token 已过期 | 重新发起登录 |
| 401 | `OIDC_ID_TOKEN_IAT` | ID Token 签发时间异常 | 检查时钟偏移配置 |
| 401 | `OIDC_ID_TOKEN_NBF` | ID Token 尚未生效 | 检查时钟偏移配置 |
| 401 | `OIDC_ID_TOKEN_NONCE` | ID Token nonce 不匹配 | 重新发起登录 |
| 401 | `OIDC_DISCOVERY_INVALID` | Discovery 文档无效 | 检查 OIDC issuer 配置 |
| 401 | `OIDC_ISSUER_MISMATCH` | Discovery issuer 不匹配 | 检查 OIDC issuer 配置 |
| 401 | `OIDC_HTTP_ERROR` | Discovery 或 JWKS 请求失败 | 可退避重试 |
| 401 | `OIDC_JWKS_INVALID` | JWKS 文档无效 | 检查 OIDC 配置 |
| 401 | `OIDC_JWKS_KEY_NOT_FOUND` | JWKS 中未找到签名公钥 | 检查 OIDC 密钥配置 |

### 7.3 LDAP

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 404 | `LDAP_DISABLED` | LDAP 登录未启用 | 改用令牌或其他登录方式 |
| 401 | `LDAP_INVALID_CREDENTIALS` | LDAP 凭据无效 | 修正账号密码；不要自动重试 |
| 502 | `LDAP_NO_SUCH_OBJECT` | LDAP 对象不存在 | 检查搜索基准与过滤器 |
| 502 | `LDAP_INSUFFICIENT_ACCESS` | 服务账号权限不足 | 检查 Bind DN 权限 |
| 502 | `LDAP_OPERATIONS_ERROR` | LDAP 操作失败 | 可退避重试 |
| 502 | `LDAP_PROTOCOL_ERROR` | LDAP 协议错误 | 检查 LDAP 配置 |
| 504 | `LDAP_TIMEOUT` | LDAP 请求超时 | 可退避重试 |
| 502 | `LDAP_SIZE_LIMIT` | LDAP 结果超出限制 | 缩小查询范围 |
| 502 | `LDAP_ADMIN_LIMIT` | LDAP 管理限制 | 检查服务端限制 |
| 502 | `LDAP_BUSY` | LDAP 服务繁忙 | 可退避重试 |
| 502 | `LDAP_UNAVAILABLE` | LDAP 服务不可用 | 检查 LDAP 服务；可退避重试 |
| 502 | `LDAP_TLS_CERT_ERROR` | LDAP 服务端证书链校验失败 | 配置私有 CA 或核对证书链；不要关闭校验 |
| 502 | `LDAP_TLS_HOSTNAME_MISMATCH` | LDAP 服务端证书域名不匹配 | 检查 LDAP URL 主机与证书 SAN |
| 502 | `LDAP_TLS_CLIENT_CERT_ERROR` | LDAP mTLS 客户端证书未通过校验 | 检查客户端证书、私钥与服务端信任 |
| 502 | `LDAP_OPERATION_FAILED` | 未映射的 LDAP 操作失败 | 可退避重试 |

### 7.4 限流与配对

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 429 | `RATE_LIMITED` | 窗口内请求次数超限 | 按 `Retry-After` 重试 |
| 429 | `RATE_LIMITED_LOCKED` | 连续失败达到阈值后临时锁定 | 等待锁定结束 |
| 429 | `PAIRING_BUSY` | 待使用配对码已达上限 | 等待现有配对码过期 |
| 503 | `PAIRING_UNAVAILABLE` | 设备配对未启用 | 启用配对或改用令牌 |
| 400 | `INVALID_BRIDGE_HEADER` | 缺少桥接请求头 | 补充 `x-yuna-bridge: 1` |
| 403 | `EXTENSION_REJECTED` | 扩展 ID 格式非法、不在受信列表或与来源不一致 | 核对扩展 ID 与受信列表；不要重试 |
| 403 | `ORIGIN_REJECTED` | 扩展来源非法、缺失或与已配对来源不一致 | 从扩展重新发起请求；不要伪造 `Origin` |
| 400 | `INVALID_CREDENTIAL_ID` | 桥接凭证标识无效 | 修正凭证标识 |
| 404 | `CREDENTIAL_NOT_FOUND` | 桥接凭证不存在 | 刷新凭证列表 |

远程桥 WebSocket 配对阶段的 `pairError.code` 在启用 attestation 后新增并稳定返回：`attestationRequired`（未携带签名）、`attestationInvalid`（未知密钥或签名无效）、`attestationExpired`（nonce 或时间窗过期）、`attestationReplayed`（nonce 重放）、`attestationRateLimited`（同一来源失败过多被锁定）。客户端不得因这些错误重试绕过，必须修复扩展签名或等待锁定结束；未配置受信密钥时不会返回这些错误。

### 7.5 任务与下载

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 400 | `INVALID_GID` | 任务 GID 格式非法 | 修正 GID |
| 400 | `INVALID_GID_LIST` | 任务 GID 列表为空 | 提供至少一个 GID |
| 400 | `TOO_MANY_GIDS` | 单次批量操作任务数超限 | 拆分批次 |
| 400 | `INVALID_DIRECTION` | 队列移动方向不支持 | 使用 `up/down/top/bottom` |
| 400 | `INVALID_RE_ADD_MODE` | 任务重加模式不支持 | 使用允许的重加模式 |
| 400 | `INVALID_DUPLICATE_POLICY` | 种子去重策略不支持 | 使用允许的去重策略 |
| 400 | `MIXED_TASK_SOURCE` | torrent 与 metalink 同时提交 | 只选择一种来源 |
| 400 | `INVALID_URI` | 下载地址为空、过长、含控制字符或格式错误 | 修正下载地址 |
| 400 | `INVALID_URI_LIST` | 下载地址列表为空 | 提供至少一个地址 |
| 400 | `TOO_MANY_URIS` | 单次添加地址数超限 | 拆分批次 |
| 400 | `UNSUPPORTED_URI_SCHEME` | 下载协议不在允许范围 | 使用允许的协议 |
| 400 | `INVALID_FILE_INDEXES` | BT 文件序号列表非法 | 修正文件序号 |
| 400 | `FILE_INDEX_OUT_OF_RANGE` | 文件序号超出任务文件数量 | 刷新任务文件列表后重新选择 |
| 400 | `BT_FILE_SELECTION_NOT_BT` | 非 BT 任务不支持文件选择 | 仅对 BT 任务调整选择 |
| 400 | `BT_FILE_PRIORITY_UNSUPPORTED` | aria2 不支持逐文件优先级 | 仅使用选择/跳过；优先级保持普通 |
| 409 | `BT_FILE_SELECTION_STATUS_UNSUPPORTED` | 当前任务状态不支持调整文件选择 | 在活动、等待或暂停状态调整 |
| 400 | `INVALID_OPTION` | aria2 选项类型不支持 | 修正选项值 |
| 400 | `BLOCKED_OPTION` | 选项被服务端策略禁止 | 移除被禁止的选项 |
| 400 | `INVALID_OUT` | 输出文件名非法 | 修正文件名 |
| 400 | `OUT_REQUIRES_SINGLE_URI` | 指定输出名时提交了多个地址 | 改为单个地址 |
| 400 | `INVALID_HEADER` | 自定义请求头内容非法 | 修正请求头 |
| 400 | `INVALID_BASE64` | 文件内容不是合法 base64 | 修正编码 |
| 400 | `EMPTY_PAYLOAD` | 上传内容为空 | 提供非空内容 |
| 400 | `INVALID_TORRENT` | 种子解析失败 | 修正种子文件 |
| 400 | `INVALID_TORRENT_NAME` | 种子名称包含非法路径 | 修正种子名称 |
| 400 | `INVALID_OPTIONS` | `options` 查询参数不是 JSON 对象 | 修正 JSON 字符串 |
| 404 | `TASK_NOT_FOUND` | 任务不存在 | 刷新任务列表 |
| 409 | `BT_DUPLICATE_CONFLICT` | 相同种子存在冲突任务 | 按去重策略处理或删除旧任务 |
| 409 | `BT_OUTPUT_CONFLICT` | 无法生成可用的副本目录 | 清理目标目录后重试 |
| 409 | `TORRENT_METADATA_MISSING` | 任务缺少 info hash | 重新添加种子 |
| 409 | `TORRENT_METADATA_MISMATCH` | 种子元数据与任务不匹配 | 核对种子与任务 |
| 413 | `PAYLOAD_TOO_LARGE` | 上传内容超过服务端上限 | 缩小文件或调整上限 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 上传类型不受支持 | 使用 `application/x-bittorrent` 或 `application/octet-stream` |
| 500 | `TORRENT_STORE_FAILED` | 种子持久化失败 | 检查磁盘后重试 |
| 502 | `ARIA2_ADD_FAILED` | 添加任务到 aria2 失败 | 检查引擎；可退避重试 |
| 502 | `ARIA2_ADD_METALINK_FAILED` | Metalink 添加失败或未返回 GID | 检查引擎与文件 |
| 502 | `ARIA2_ADD_TORRENT_FAILED` | 种子添加失败 | 检查引擎与种子 |
| 502 | `ARIA2_TASK_STATUS_FAILED` | 读取 aria2 任务状态失败 | 可退避重试 |

### 7.6 幂等

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 400 | `INVALID_IDEMPOTENCY_KEY` | `Idempotency-Key` 超过 128 字符 | 缩短幂等键后重试 |
| 409 | `IDEMPOTENCY_CONFLICT` | 相同幂等键对应不同请求内容 | 核对请求或更换幂等键 |

### 7.7 设置、Tracker、限速、NAT 与 GeoIP

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 400 | `INVALID_SETTINGS` | 设置请求体不是对象 | 修正请求体 |
| 400 | `INVALID_PROXY` | 代理地址或 no-proxy 规则非法 | 修正代理地址；绕过列表仅接受域名、IP 或 CIDR |
| 400 | `PROXY_UNSUPPORTED` | aria2 1.36 不支持该代理协议（如 SOCKS5/SOCKS5H） | 改用 HTTP/HTTPS 代理；桌面端可使用 SOCKS5 桥接 |
| 502 | `PROXY_APPLY_FAILED` | 代理下发失败，已保持原有设置与直连回退 | 检查代理地址、端口与认证后重试 |
| 400 | `INVALID_TRACKER_URL` | Tracker 地址格式或协议非法 | 修正 Tracker 地址 |
| 400 | `INVALID_TRACKER_OPTIONS` | Tracker 探测或同步选项非法 | 修正选项 |
| 400 | `INVALID_TRACKERS` | Tracker 列表元素、数量或协议非法 | 修正 Tracker 列表 |
| 400 | `INVALID_BLACKLIST` | Tracker 黑名单元素、数量或协议非法 | 修正黑名单 |
| 400 | `INVALID_TRACKER_LIST` | Tracker 源未返回有效条目 | 检查订阅源 |
| 400 | `INVALID_TUNING` | 下载调优字段类型或范围非法 | 修正调优参数 |
| 400 | `INVALID_SEED_TARGET` | 做种目标字段类型、范围或任务类型非法 | 分享率 0–100、做种时长 0–525600 分钟；仅 BT 任务可设置 |
| 409 | `SEED_TARGET_CONFLICT` | 任务当前状态不支持修改做种目标 | 在活动、等待或暂停状态重试 |
| 502 | `SEED_TARGET_UPDATE_FAILED` | aria2 拒绝或无法应用做种目标 | 检查任务状态后重试 |
| 400 | `INVALID_SPEED_LIMIT` | 限速配置字段类型或取值非法 | 修正限速配置 |
| 400 | `INVALID_IP` | IP 地址格式非法 | 修正 IP |
| 400 | `TRACKER_LIST_TOO_LARGE` | Tracker 源响应超过 1MB | 更换订阅源 |
| 500 | `SETTINGS_PERSIST_FAILED` | 设置持久化失败 | 检查磁盘后重试 |
| 502 | `TRACKER_SYNC_FAILED` | Tracker 源请求失败 | 检查订阅源；可退避重试 |
| 502 | `NAT_REMAP_FAILED` | 刷新端口映射失败 | 检查 NAT 能力；可退避重试 |
| 502 | `GEOIP_UPDATE_FAILED` | GeoIP 数据库更新失败 | 检查网络与源；可退避重试 |

### 7.8 历史与通知

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 400 | `INVALID_NOTIFICATION_ID` | 通知主键不是正整数 | 修正通知 ID |
| 400 | `INVALID_NOTIFICATIONS` | 通知偏好结构非法 | 修正通知偏好 |
| 404 | `NOTIFICATION_NOT_FOUND` | 通知不存在 | 刷新通知列表 |
| 503 | `NOTIFICATIONS_UNAVAILABLE` | 通知存储不可用，已降级为只读历史 | 稍后重试或检查存储 |

### 7.9 媒体

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 400 | `INVALID_MEDIA_ID` | 媒体任务标识非法 | 修正任务 ID |
| 400 | `MEDIA_INVALID_REQUEST` | 媒体地址或请求参数无法解析 | 修正请求 |
| 400 | `MEDIA_UNSUPPORTED` | 媒体类型或直播清单不支持 | 更换媒体源 |
| 400 | `MEDIA_DRM_PROTECTED` | 媒体受 DRM 保护 | 更换媒体源 |
| 400 | `MEDIA_LIMIT` | 分片数量或并发超出限制 | 调整媒体源或限制 |
| 400 | `MEDIA_PARSE` | 媒体清单解析失败 | 检查媒体源 |
| 400 | `MEDIA_MERGE_EMPTY` | 未选择需要合并的分片 | 选择至少一个分片 |
| 400 | `MEDIA_MERGE_LIMIT` | 分片数量超出限制 | 减少分片数量 |
| 400 | `MEDIA_MERGE_DUPLICATE` | 分片重复选择 | 去重后重试 |
| 400 | `MEDIA_MERGE_PATH_ESCAPE` | 分片或输出路径超出任务目录 | 只提交任务目录内路径 |
| 400 | `MEDIA_MERGE_SEGMENT_INVALID` | 分片为空或不是普通文件 | 检查分片文件 |
| 400 | `MEDIA_MERGE_UNSUPPORTED` | 分片或输出扩展名不受支持 | 更换分片或输出扩展名 |
| 403 | `MEDIA_PRIVATE_HOST` | 媒体地址指向私有或回环主机 | 使用公网地址 |
| 404 | `MEDIA_TASK_NOT_FOUND` | 媒体任务不存在 | 刷新媒体任务列表 |
| 404 | `MEDIA_MERGE_SEGMENT_MISSING` | 分片不存在 | 刷新分片列表 |
| 404 | `MEDIA_MERGE_TASK_DIR_MISSING` | 媒体任务目录不存在 | 刷新任务或重新下载 |
| 409 | `MEDIA_DUPLICATE` | 相同媒体任务已存在 | 复用已有任务 |
| 409 | `MEDIA_TASK_CONFLICT` | 当前任务状态不允许该操作 | 刷新状态后重试 |
| 409 | `MEDIA_MERGE_ACTIVE` | 任务或所选分片正在写入 | 等待任务结束或换分片 |
| 409 | `MEDIA_MERGE_OUTPUT_CONFLICT` | 输出文件名连续冲突 | 更换输出文件名 |
| 500 | `MEDIA_INTERNAL` | 媒体处理内部错误 | 可退避重试 |
| 500 | `MEDIA_FFMPEG_FAILED` | FFmpeg 启动或合并失败 | 检查 FFmpeg 与磁盘 |
| 500 | `MEDIA_MERGE_FAILED` | 合并执行失败 | 可重试 |
| 500 | `MEDIA_MERGE_OUTPUT_SIZE_MISMATCH` | 输出大小与分片总大小不一致 | 可重试，失败时检查磁盘 |
| 502 | `MEDIA_NETWORK` | 媒体网络请求失败 | 可退避重试 |
| 502 | `MEDIA_SEGMENT_HTTP` | 媒体分片请求失败 | 可退避重试 |
| 502 | `MEDIA_SEGMENT_REDIRECT` | 分片重定向次数超限 | 检查媒体源 |
| 503 | `MEDIA_FFMPEG_MISSING` | FFmpeg 不可用 | 配置 `YUNA_FFMPEG_PATH` |
| 504 | `MEDIA_FFMPEG_TIMEOUT` | FFmpeg 合并超时 | 可退避重试或调整超时 |

### 7.10 插件

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 400 | `INVALID_PLUGIN_BODY` | 插件接口请求体字段非法 | 修正请求体 |
| 400 | `INVALID_PLUGIN_COMMAND` | 命令名不是 `<pluginId>.<commandId>` | 修正命令名 |
| 400 | `PLUGIN_INVALID_MANIFEST` | 插件清单无效或更新包标识不匹配 | 修正清单或更新包 |
| 400 | `PLUGIN_ENGINE_UNSUPPORTED` | 插件声明的引擎不受支持 | 使用支持的 `engines.yuna` |
| 400 | `PLUGIN_ENGINE_INCOMPATIBLE` | 插件与当前引擎版本不兼容 | 升级插件或服务 |
| 400 | `PLUGIN_SIGNATURE_MISSING` | 插件包缺少签名文件 | 重新签名插件包 |
| 400 | `PLUGIN_SIGNATURE_UNTRUSTED` | 插件签名密钥不受信任 | 使用受信密钥签名 |
| 400 | `PLUGIN_SIGNATURE_INVALID` | 插件签名校验失败 | 重新签名插件包 |
| 400 | `PLUGIN_SOURCE_INVALID` | 安装来源字段非法、来源歧义或地址指向私网 | 仅提供 `sourcePath`/`url`/`registry` 之一并修正地址 |
| 400 | `PLUGIN_SOURCE_UNSUPPORTED_URL` | 下载地址不是 http/https | 改用 http 或 https |
| 400 | `PLUGIN_SOURCE_REDIRECT_LIMIT` | 下载重定向次数超限 | 使用稳定直链 |
| 400 | `PLUGIN_UPLOAD_INVALID_NAME` | 上传文件名为空、含路径或扩展名不受支持 | 使用基础文件名与 `.zip`/`.yunaext` |
| 400 | `PLUGIN_UPLOAD_EMPTY` | 上传包为空 | 重新上传完整包 |
| 400 | `PLUGIN_REGISTRY_PACKAGE_MISSING` | 注册表条目缺少可安装包 | 等待发布方补齐或改用其他来源 |
| 404 | `PLUGIN_REGISTRY_ENTRY_NOT_FOUND` | 注册表不存在指定插件或版本 | 检查标识与版本 |
| 409 | `PLUGIN_REGISTRY_REVOKED` | 注册表条目已被撤销 | 改用未撤销版本 |
| 413 | `PLUGIN_SOURCE_TOO_LARGE` | 远程插件包超过大小上限 | 使用更小的包 |
| 413 | `PLUGIN_UPLOAD_TOO_LARGE` | 上传插件包超过大小上限 | 压缩包后重试 |
| 502 | `PLUGIN_SOURCE_DOWNLOAD_FAILED` | 远程插件包下载失败 | 检查网络、证书与地址后重试 |
| 503 | `PLUGIN_REGISTRY_UNAVAILABLE` | 注册表未配置或索引不可用 | 配置 `marketplace-source.json` 或 `YUNA_PLUGIN_MARKET_URL` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 上传内容类型不是 zip/yunaext | 使用支持的内容类型 |
| 400 | `PLUGIN_COMMAND_DEPTH_EXCEEDED` | 插件命令调用深度超限 | 检查插件命令递归调用 |
| 400 | `PLUGIN_COMMAND_INVALID_ARGUMENTS` | 插件命令参数不符合 schema | 修正命令参数 |
| 403 | `PLUGIN_COMMAND_NOT_PUBLIC` | 插件命令未公开 | 使用公开命令 |
| 404 | `PLUGIN_NOT_FOUND` | 插件不存在 | 刷新插件列表 |
| 404 | `PLUGIN_NOT_INSTALLED` | 插件未安装 | 先安装插件 |
| 404 | `PLUGIN_COMMAND_NOT_FOUND` | 插件命令不存在 | 检查命令名 |
| 409 | `PLUGIN_ALREADY_INSTALLED` | 插件已安装 | 改用更新接口 |
| 409 | `PLUGIN_VERSION_CONFLICT` | 插件版本目录已存在 | 递增版本或先卸载 |
| 409 | `PLUGIN_CONSENT_REQUIRED` | 插件新增权限需要二次确认 | 由用户确认后重试 |
| 409 | `PLUGIN_DISABLED` | 插件未启用 | 先启用插件 |
| 429 | `PLUGIN_COMMAND_RATE_LIMITED` | 插件命令调用过于频繁 | 按退避策略重试 |
| 500 | `PLUGIN_EXECUTION_FAILED` | 插件执行失败 | 查看诊断后重试 |
| 500 | `PLUGIN_COMMAND_FAILED` | 插件命令执行失败 | 查看诊断后重试 |
| 500 | `PLUGIN_INTERNAL_ERROR` | 插件路由未映射的内部错误 | 可退避重试 |
| 500 | `PLUGIN_STORE_FAILED` | 插件状态持久化失败 | 检查磁盘后重试 |
| 500 | `PLUGIN_NOT_FOUND` | 插件注册内部失败（状态码 500 时） | 查看诊断后重试 |
| 502 | `PLUGIN_COMMAND_INVALID_RESULT` | 插件命令返回值不符合 schema | 检查插件实现 |
| 503 | `PLUGIN_TRUST_ROOT_INVALID` | 插件信任根不可用 | 修复信任根后重试 |

### 7.11 BT 存储与目录

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 400 | `INVALID_DIRECTORY` | 目录路径非法 | 修正目录 |
| 400 | `INVALID_STORAGE_MODE` | 存储操作模式不支持 | 使用 `copy/move` 等允许模式 |
| 400 | `INVALID_OPERATION_ID` | 存储操作标识非法 | 修正操作 ID |
| 400 | `NOT_A_DIRECTORY` | 目标路径不是目录 | 使用目录路径 |
| 400 | `TORRENT_INVALID` | 种子元数据无法解析 | 修正种子 |
| 400 | `STORAGE_TARGET_REQUIRED` | 缺少目标目录 | 提供目标目录 |
| 400 | `STORAGE_TARGET_NOT_FOUND` | 目标目录不存在 | 创建目录后重试 |
| 400 | `STORAGE_PLAN_INVALID` | 存储计划非法 | 修正目标或文件选择 |
| 400 | `STORAGE_NOT_BT_TASK` | 任务不是 BT 任务 | 仅对 BT 任务执行 |
| 400 | `DIRECTORY_NOT_ABSOLUTE` | 目录必须为绝对路径 | 使用绝对路径 |
| 400 | `DIRECTORY_NOT_ALLOWED` | 目录不在允许范围 | 使用允许目录 |
| 403 | `DIRECTORY_FORBIDDEN` | 没有目录访问权限 | 检查目录权限 |
| 404 | `DIRECTORY_NOT_FOUND` | 目录不存在 | 刷新目录 |
| 409 | `STORAGE_DUPLICATE_TASK` | 已有相同种子的活动任务 | 先处理已有任务 |
| 409 | `STORAGE_NO_SELECTED_FILES` | 任务没有选中的文件 | 选择文件后重试 |
| 409 | `STORAGE_OPERATION_CONFLICT` | 任务已有存储操作进行中 | 等待当前操作结束 |
| 404 | `STORAGE_OPERATION_NOT_FOUND` | 存储操作不存在 | 刷新操作状态 |
| 409 | `STORAGE_OPERATION_NOT_RUNNING` | 存储操作已结束，无法取消 | 刷新操作状态 |
| 409 | `STORAGE_TARGET_CONTROL_EXISTS` | 目标控制文件已存在 | 清理目标后重试 |
| 409 | `STORAGE_TARGET_EXISTS` | 目标路径已存在 | 更换目标或允许覆盖策略 |
| 409 | `STORAGE_TARGET_INVALID` | 目标路径不是目录 | 使用目录路径 |
| 409 | `STORAGE_TARGET_OCCUPIED` | 目标路径被其他任务占用 | 更换目标目录 |
| 409 | `STORAGE_UNSUPPORTED_STATUS` | 当前任务状态不支持存储操作 | 等待任务停止 |
| 404 | `TASK_VERIFICATION_NOT_FOUND` | 任务尚无持久化校验结果 | 先发起重新校验 |
| 500 | `DIRECTORY_POLICY_EMPTY` | 未配置允许浏览的目录 | 部署方配置允许目录 |

### 7.12 NAS

| 状态 | 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- | --- |
| 400 | `INVALID_NAS_PATH` | NAS 路径为空 | 提供路径 |
| 400 | `NAS_SYMLINK_NOT_ALLOWED` | NAS 路径包含符号链接 | 使用非符号链接路径 |
| 400 | `NAS_NOT_A_DIRECTORY` | NAS 路径不是目录 | 选择目录 |
| 403 | `NAS_PATH_OUTSIDE_ROOTS` | NAS 路径超出授权根目录 | 使用授权目录内路径 |
| 403 | `NAS_PERMISSION_DENIED` | NAS 文件权限不足 | 检查 ACL 后重试 |
| 404 | `NAS_PATH_NOT_FOUND` | NAS 路径不存在 | 刷新目录 |
| 503 | `NAS_NO_AUTHORIZED_ROOTS` | NAS 未配置授权目录 | 配置授权根目录 |
| 503 | `NAS_ROOT_UNAVAILABLE` | NAS 根目录不可用 | 检查挂载与权限 |
| 400 | `INVALID_PERMISSION` | 文件权限值不支持 | 使用允许的权限 |
| 400 | `NAS_NOT_A_FILE` | NAS 路径不是普通文件 | 选择普通文件 |
| 400 | `INVALID_FILE_INDEX` | 任务文件序号非法 | 使用正整数序号 |
| 400 | `INVALID_DISPOSITION` | 文件处置方式不支持 | 使用 `inline` 或 `attachment` |
| 404 | `TASK_FILE_NOT_FOUND` | 任务文件不存在 | 刷新任务文件列表 |
| 416 | `RANGE_NOT_SATISFIABLE` | Range 非法或多段/越界 | 改用单段且不超过文件大小的范围 |
| 401 | `NAS_IDENTITY_REJECTED` | NAS 账号校验失败 | 重新认证 |
| 403 | `NAS_ORIGIN_REJECTED` | NAS 请求来源不受信 | 修正来源或代理配置 |
| 403 | `UNTRUSTED_NAS_LISTENER` | NAS 监听来源不受信 | 检查监听与网关配置 |

### 7.13 SSE 事件内错误码

| 错误码 | 含义 | 客户端处理与重试建议 |
| --- | --- | --- |
| `STREAM_ERROR` | MDXP 事件流读取失败 | 断开后按重连策略重试 |

## 8. 相关文档

- 机器可读契约与统一 `Error` schema：[`docs/openapi/headless-server.yaml`](./openapi/headless-server.yaml)
- 接口、认证、限流与部署说明：[`docs/headless-server.md`](./headless-server.md)
- API 版本、弃用与兼容策略：[`docs/api-versioning.md`](./api-versioning.md)
- 运维、升级与回滚：[`docs/download-center-operations.md`](./download-center-operations.md)
- 安全模型与权限矩阵：[`docs/download-center-security.md`](./download-center-security.md)
