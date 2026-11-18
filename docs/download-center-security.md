# 下载中心安全基线

本文汇总下载中心当前的安全边界、已修复项、接受风险与回归用例，供部署方评估与审计复核。实现细节以代码与测试为准。

## 1. 身份与权限

| 身份 | 能力 |
| --- | --- |
| `viewer` | 只读任务、历史、通知；拒绝媒体写入 |
| `downloader` | 下载写入、管理自己创建的媒体任务；拒绝设置、插件、用户、审计与配对审批 |
| `operator` / `admin` | 设置、Tracker、NAT、GeoIP、插件、用户、会话、审计、配对与桥接管理 |

- 设备令牌固定降为 `downloader`，不能提升为操作员或管理员。
- 操作员令牌可换取 HttpOnly 会话 Cookie；浏览器不再保存访问令牌。
- Cookie 写请求校验 `Sec-Fetch-Site`/`Origin`，跨站请求返回 `403 CSRF_REJECTED`。
- 所有权限拒绝写入审计；会话、用户、令牌撤销均记录审计事件。

## 2. 令牌与凭据

- 操作员令牌、设备令牌与插件秘密不写入发布物料、日志或备份。
- 设备令牌只保存 SHA-256 摘要；会话只保存令牌摘要。
- 媒体任务持久化剥离源站 `headers`/`cookies`，避免凭据落盘。
- `media-tasks.json`、插件状态、SQLite/WAL 在 POSIX 平台收紧到 `0600`，目录 `0700`。
- 备份默认排除认证、插件秘密、桥接凭据与审计；需要包含时必须显式开启。

## 3. 路径与文件

- 下载目录受允许目录白名单约束；NAS 路径校验处理大小写与尾斜杠绕过。
- 目录浏览、BT 文件选择、移动与删除均重新校验目标路径。
- ZIP 解压按实际写入字节限制总量，避免声明大小与实际大小不一致导致磁盘耗尽。
- 插件包安装拒绝符号链接、路径穿越与超限归档；签名摘要排除 `plugin.sig`、`.git`、`node_modules`、测试文件与开发密钥。

## 4. 网络出站

- 媒体下载默认拒绝私网与回环主机，客户端解析结果参与校验；本地开发可显式开启。
- 插件 HTTP 能力按 `hostPermissions` 与私网拦截执行。
- 桌面端远程市场索引要求 HTTPS，限制大小、重定向、超时与回滚；索引与包均校验签名与密钥生命周期。
- Headless 插件支持本地路径、URL、上传与注册表四类来源：URL 仅允许 http/https，禁止凭据、本地与私网地址，最多 5 次重定向且单包上限 32 MiB；上传只接受基础 `.zip`/`.yunaext` 文件名与 32 MiB 原始字节；注册表只接受插件标识与版本，索引地址来自既有市场源配置，禁止请求方指定任意索引或本地路径。
- 下载 URL 允许用户配置的私网地址，这是自建 NAS/内网下载的既有能力；部署方应通过网络 ACL 与认证限制入口。
- Tracker 源地址允许内网地址，供私有 Tracker 分发；仅 operator/admin 可写。
- `X-Forwarded-For` 只在显式配置 `YUNA_TRUST_PROXY` 时生效；未配置时忽略客户端伪造头，避免限流与审计 IP 污染。
- 远程扩展桥校验扩展来源格式：Chromium 必须为 32 位 `[a-p]` 扩展 ID，Firefox 必须为标准 UUID 形式的 `moz-extension` 主机名；带路径、查询、片段、端口或用户信息的来源一律拒绝。
- `YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS` 可配置准入白名单（逗号分隔），仅放行精确匹配的 `chrome-extension://<id>` 或 `moz-extension://<uuid>` 来源，其余返回 `403 origin-not-allowed`。默认空值表示不启用额外白名单以保持既有部署兼容，生产环境建议显式配置。
- 远程扩展桥在 WebSocket 升级最前执行预认证限流：按 socket `remoteAddress` 维护滑动窗口，单 IP 每分钟 30 次、全局每分钟 300 次；单 IP 超限锁定 60 秒、全局超限锁定 30 秒，被拒绝时返回 `429 Too Many Requests` 与 `Retry-After`，不进入准入与握手。
- 升级限流只使用 socket 的 `remoteAddress`，不读取 `X-Forwarded-For`，避免客户端伪造绕过；反向代理部署时该地址通常是代理地址，所有客户端共享同一配额，需要在代理层单独限流或保证来源地址透传。

## 5. 插件与市场

- 外部插件的新安装与更新默认必须签名；签名缺失、无效、不受信任、密钥撤销或过期均拒绝安装/更新。升级前已持久化的未签名插件仍可加载，并由诊断标记，便于逐步迁移。
- 信任锚只读，打包环境不读取环境变量或 cwd；轮换通过发布新版本完成。
- 桌面端市场索引、缓存与插件包统一使用 `notBefore`/`notAfter`/`revokedAt` 生命周期；Headless 在安装/更新时对所有来源执行同一套插件签名校验，注册表来源额外校验索引签名（迁移模式可显式放开未签名索引）、包 SHA-256 与声明大小，且不允许绕过签名策略。
- 插件运行在 QuickJS 沙箱，能力声明、授权、HTTP 私网拦截与 FFmpeg 参数校验仍然生效。

## 6. 日志与审计

- 请求日志对 `authorization`、`proxy-authorization`、Cookie 与密钥字段脱敏。
- 审计记录登录成功/失败、退出、会话撤销、权限拒绝、用户与角色变更、插件与设置变更。
- 诊断包与备份不包含令牌、密钥、Cookie 或私网地址；导出前按发布说明复核。

## 7. 接受风险

| 风险 | 原因 | 缓解 |
| --- | --- | --- |
| 下载 URL 可指向私网 | NAS/内网下载是核心场景 | 仅认证用户可写；入口 ACL；媒体路径单独拒绝私网 |
| Tracker 源可为内网地址 | 私有 Tracker 列表分发 | 仅 operator/admin；超时与大小限制 |
| 未配置可信代理时忽略转发头 | 防止伪造 IP | 反向代理部署时显式配置可信代理 |
| 历史签名与读取存在本地 TOCTOU | 本地文件系统能力 | 受控安装目录与操作系统 ACL |
| 未签名历史插件仍可加载 | 兼容迁移 | 诊断标记未签名（Headless 为 `missing`）；新安装与更新默认拒绝 |
| Headless URL/注册表来源依赖出站网络 | 支持自建分发与市场安装 | 仅 operator/admin 可写；限制协议、私网、重定向与包大小；仍强制签名校验 |
| 依赖审计中危项 | 官方 registry 快照 `2026-11-17`：critical 0、high 0、moderate 23、low 2 | 中危按发布节奏继续升级；每次发布执行 `pnpm run security:audit` 并归档，出现 critical/high 时阻断 |

### 7.1 依赖治理

- 直接依赖已升级到修复版本：`simple-git@4.1`、`@modelcontextprotocol/sdk@1.32`、`axios@1.21`、`sharp@0.35`、`undici@7.30`、`zod@4.6`、`tar@7.5.23`、`music-metadata@11.16`、`systeminformation@5.33`、`node-forge@1.4.3`、`pdfjs-dist@4.10`、`socket.io@4.8`、`@tiptap/*@3.34`。
- 传递依赖通过 `pnpm.overrides` 固定到修复版本：`proxy-addr`、`adm-zip`、`body-parser@1`、`brace-expansion@1`、`follow-redirects`、`fstream`、`js-yaml@3/4`、`sharp`、`axios`。
- `xlsx` 的 npm 版本无修复版本，改为 SheetJS 官方发布包 `0.20.3`。
- `pdfjs-dist` 升级为 ESM legacy 构建；Jest 无法直接加载 `.mjs`，真实抽取改由 `pnpm run smoke:pdf` 在 Node/CI 中验证。
- Docker 生产依赖清单同步升级 `axios`、`tar`、`zod` 并覆盖 `proxy-addr`、`body-parser`；独立 npm 审计快照为 critical 0 / high 0 / moderate 2。

## 8. 回归用例

- `src/server/__tests__/deviceScope.test.ts`：设备令牌权限边界。
- `src/server/__tests__/isolation.test.ts`：租户/用户任务与媒体隔离。
- `src/server/__tests__/nasAuth.test.ts`、`nasFiles.test.ts`：NAS 路径与身份。
- `src/server/__tests__/mediaServiceControls.test.ts`、`mediaOwnershipService.test.ts`：媒体权限与凭据剥离。
- `src/server/__tests__/security.test.ts`、`requestLogging.test.ts`：安全头、日志脱敏与限制。
- `src/server/__tests__/csrf.test.ts`、`authRoutes.test.ts`：Cookie 会话与 CSRF。
- `src/server/__tests__/plugins.signature.test.ts`、`pluginCli.test.ts`：签名、撤销、离线市场。
- `src/server/__tests__/plugins.sources.test.ts`：URL/上传/注册表安装、非法协议、超限包、签名失败与回滚。
- `src/server/__tests__/backupService.test.ts`：备份排除秘密与恢复校验。
- `src/server/bridgeSecure/__tests__/upgradeRateLimiter.test.ts`：升级预认证限流窗口、锁定、全局配额与地址归一化。

## 9. 发布前检查

1. 执行 `pnpm run security:audit`：使用官方 registry 审计生产依赖，并写入 `build/security/audit.json` 与 `audit-summary.md`；存在 critical/high 时退出码为 1。高危为 0 或有书面接受记录。
2. 复核反向代理是否配置可信代理、TLS 与入口 ACL。
3. 复核备份、诊断包与日志不含令牌、密钥、Cookie、私网地址。
4. 复核插件信任锚与撤销策略，确认旧密钥已按计划失效。
