# 第十一期第四轮 R4-07：安全 / 供应链 / 签名 / 数据保护（只读可执行清单）

> 上游：`D:\code\oh-my-pi`（19.4.1）。下游：`D:\code\me\yuan-platform`（Electron + React/TS，版本 `0.0.5`）。
> 方法：只读核对下游 `bundle-ide-tool.mjs`、`verify-worker-staging.ts`、`generate-sbom.mjs`、`natives-matrix.mjs`、`security-audit.mjs`、electron-builder 配置、`.github/workflows/*`、`safeStorage`/日志/脱敏/审批/MCP/插件签名实现。
> 去重：不重复 `phase11-r3-09-cross-cutting-delivery-security.md` 已展开的依赖升级面与 schema 迁移；本轮只把安全项落成「现状 / 风险 / 修复 / 验收 / 是否本轮做」。
> 约束：只读，未运行 build/package/test，除本文件外未写仓库文件。

---

## 1. 背景

R3-09 已指出四项存量高风险：worker SBOM 缺失、worker staging 裸 `bun install`、arm64 native 版本偏斜、更新包未签名。本轮把安全域拆成 6 组，逐项确认真实代码落点，给出可直接执行的验收命令与发布门禁清单。结论先行：

1. 供应链最大实锤是 **worker staging 既无 `--ignore-scripts` 也无 lockfile**，且发布 job 用非 frozen 安装，构建期依赖解析不确定。
2. 签名面 **Windows 无代码签名、无 `publisherName` 校验、mac 公证因缺 secret 被跳过、发布清单仅 sha256 无签名**，均为存量高危。
3. 数据保护基础较好：日志有统一外发闸门 + 脱敏、凭据多数走 `safeStorage`、遥测默认关闭且仅本地 trace；缺口集中在「全量凭据覆盖核对」和「URL/PII 统一脱敏」。
4. 命令执行基础较好：`executeCommand` 无 cwd 入参、cwd 固定工作区、默认需确认、`isApprovalGated` fail-closed；剩余是危险命令规则与 native 升级后的 execve 语义。
5. MCP/插件：插件侧已有 Ed25519 签名 + 可信公钥 + HTTPS/私网拦截 + 完整性校验；MCP 侧 workspace stdio 未信任会 `skip-pending-trust`，但 `npx -y` 默认自动安装远程包是主要信任缺口。
6. 原型污染防护已覆盖多个入口，建议收敛为共享安全合并工具并补 fuzz。

---

## 2. 供应链

### 2.1 逐项清单

| # | 现状（证据） | 风险 | 修复动作 | 验收 | 本轮做 |
|---|---|---|---|---|---|
| S1 worker staging 脚本执行 | `scripts/bundle-ide-tool.mjs:78` `spawnSync(bunExe, ['install'])`；`:96` `bun add @oh-my-pi/pi-natives-win32-arm64@...`；`scripts/verify-worker-staging.ts:191` 同为裸 `bun install`。 | **高**：任一上游/传递依赖带 postinstall 即在构建机执行任意代码。 | 两处改 `bun install --ignore-scripts`；arm64 回退 `bun add --ignore-scripts`；若确有包需构建产物，显式 `trustedDependencies` 白名单并记录理由。 | 改动后 `verify:worker-staging` 仍 ready+ping 通过；构建日志无脚本执行；缺失产物时 fail-loud 而非静默。 | **是** |
| S2 lockfile 完整性 | staging 的 `package.json` 由脚本按需生成（`bundle-ide-tool.mjs:181-204`），**无 `bun.lock`**；`build/ide-tool-poc/package.json` 仅钉顶层 `@oh-my-pi/pi-coding-agent: 19.2.1`，传递依赖随解析漂移。`publish.yml` publish job 用 `pnpm run install:all`（内部 `pnpm install`，非 frozen）；`test.yml` 也是非 frozen。 | **高**：同一 tag 两次构建可能装到不同传递依赖，产物不可复现，供应链审计失真。 | 提交/生成 staging `bun.lock` 并以 `bun install --frozen-lockfile` 安装；发布链路改 `pnpm install --frozen-lockfile`（或 `--frozen-lockfile` 等价），禁止发布时解析新版本。 | 两次干净构建 lock 哈希一致；人为改 package.json 不更新 lock 时构建失败；发布日志显示 frozen。 | **是** |
| S3 SBOM 覆盖 worker/native | `scripts/generate-sbom.mjs:63` 仅 `pnpm licenses list --json --prod`，覆盖宿主 prod；实测不含 `@oh-my-pi/pi-coding-agent`、`pi-natives`、`puppeteer-core`。`prepackage` 会调用它，但没有 worker staging 扫描。 | **高**：出厂 worker bundle 主体依赖与 native 包的许可证/漏洞清单缺席，合规与应急响应失真。 | 增加 worker staging 依赖扫描（bun/`node_modules` 遍历 + `bun pm ls` 兜底），把 worker 顶层 + native leaf 合并进 `build/legal/sbom.spdx.json` 与 `THIRD_PARTY_LICENSES.txt`；unknown 许可证标 `UNKNOWN` 并计数。 | SBOM 中能检索到 `pi-coding-agent`、`pi-natives-<platform>`、`puppeteer-core`；许可证 unknown 数为 0 或已登记；发布包 `legal/` 内含合并结果。 | **是** |
| S4 依赖审计 | `scripts/security-audit.mjs:55` 走 `pnpm audit --prod --registry https://registry.npmjs.org`，`:209` 有 high/critical 时 exit 1；`scripts/dependency-license-audit.mjs` 存在。但两者**未接入** `test.yml`/`publish.yml`。 | **中**：漏洞/许可证门禁靠人工，回归时容易被绕过。 | `publish.yml` verify job 增加 `pnpm run security:audit` 与 `pnpm run deps:license-audit`；critical/high 阻断发布，例外需登记 CVE 与缓解。 | 发布流水线出现两步骤；注入一个已知高危依赖测试能被拦截。 | **是** |
| S5 registry 固定与镜像信任 | `.npmrc` 仅设 Electron/node-sass/better-sqlite3 等**二进制镜像**（npmmirror），未写 `registry=`；`pnpm.onlyBuiltDependencies` 有 14 项白名单（package.json:1082）。 | **中**：镜像产物与官方 integrity 是否对齐未核对；worker 依赖未钉版本放大风险。 | 保留二进制镜像但核对镜像 sha；对 `build/ide/vendor` 与 `resources/native` 生成 sha256 清单并入发布清单；评估 pnpm `minimumReleaseAge`（新包延迟 3 天，对齐上游 `bunfig.toml`）。 | vendored native 有 sha256 清单；清单与打包产物一致；`minimumReleaseAge` 决策有记录。 | 部分（清单是；镜像全量核对登记） |

### 2.2 供应链结论

- **必做**：S1、S2、S3、S4 的流水线接线。
- **登记**：镜像产物逐包核对、`minimumReleaseAge`（pnpm 支持度先验证）。
- **不做**：替换镜像源（会破坏既有下载链路）。

---

## 3. 签名 / 公证 / 更新完整性

| # | 现状（证据） | 风险 | 修复动作 | 验收 | 本轮做 |
|---|---|---|---|---|---|
| G1 Windows 代码签名 | `package.json:740-1024` 无 `signingHashAlgorithms`/`certificateSubjectName`/`forceCodeSigning`；`publish.yml` 无 `CSC_LINK`/`CSC_KEY_PASSWORD`；NSIS 产物未签名。 | **高**：SmartScreen 警告；更新安装器来源不可验证；被篡改的安装包可静默安装。 | 配置证书 secret（`CSC_LINK`/`CSC_KEY_PASSWORD`），`win.forceCodeSigning=true`；发布机缺失证书时 fail-loud。 | `signtool verify /pa` 通过；Windows 属性面板显示发布者；无证书时打包失败。 | 否（需证书，登记另立任务） |
| G2 publisherName 校验 | 代码中未见 `verifyUpdateCodeSignature`/`publisherName`（`src/main/utils/openclaw/updater/index.ts` 仅设 `autoDownload=false`）；electron-updater 默认在未签名时跳过签名校验。 | **高**：更新包仅靠 `latest.yml` sha512 + HTTPS，GitHub Release 被篡改即可投递。 | 在 updater 初始化设置 Windows `publisherName` 与证书 subject 一致，并确保 `verifyUpdateCodeSignature` 生效；无签名时拒绝更新而非降级放行。 | 人为替换未签名更新包，客户端拒绝安装并提示校验失败。 | 否（依赖 G1） |
| G3 mac 公证 | `package.json:775` `mac.notarize=false`；但 `afterSign: .erb/scripts/notarize.js` 在 CI 且存在 `APPLE_ID`/`APPLE_ID_PASS`/`APPLE_TEAM_ID` 时执行公证；`publish.yml` 未注入这三个 secret，故当前路径实际跳过。 | **中高**：mac 产物未公证，Gatekeeper 拦截；行为随 secret 有无而漂移。 | 明确二选一：要么注入 `APPLE_*` + `CSC` 并移除 `notarize:false` 冲突，要么删除 `afterSign` 并文档声明不公证；禁止「看似配了但永远跳过」。 | mac 构建日志出现 notarize 成功或明确 skipped 原因；`spctl -a -vv` 通过（公证路径）。 | 否（需 Apple 账号，登记） |
| G4 更新包 / 发布清单签名 | `scripts/generate-release-manifest.mjs` 仅 `sha256`；`verify-download-release.mjs` 仅比对 sha256；`latest.yml` 由 electron-builder 生成含 sha512。插件侧已有 Ed25519（`downloadPlugins/external/signature.ts`），但发布清单未复用。 | **高**：清单本身无签名，下载中心/离线分发可被替换；无法证明产物来源。 | 复用插件 `trustRoot`/Ed25519 对 `release-manifest.json` 签名，客户端验签后再下载；保留 sha256 兼容旧客户端；密钥离线保管。 | 篡改 manifest 或产物后验签失败；旧客户端忽略签名字段仍可读。 | 部分（可本轮做「签名骨架 + 校验」，密钥发放另立） |
| G5 公证/签名证书治理 | 证书、Apple 账号、密钥保管均无流程记录。 | 中 | 登记证书归属、有效期、轮换与泄露应急；密钥不入库。 | 有证书清单与到期提醒。 | 否（登记） |

---

## 4. 数据保护

| # | 现状（证据） | 风险 | 修复动作 | 验收 | 本轮做 |
|---|---|---|---|---|---|
| D1 凭据 safeStorage 覆盖 | 已用：`gateway/apiKeyStore.ts:11`、`chat/blobBroker/secretStorage.ts:4`、`mcp/oauth/storage.ts:2`、`terminal/terminalProfileSecrets.ts:4`、`downloadPlugins/secretStore/secretCipher.ts:25`、`discussionVoiceSecrets.ts`；`secretStorage` 有 plain→`safe:` 迁移；MCP OAuth 存储有 fail-closed 测试。 | **中**：需确认所有 provider key、MCP token、插件 secret、语音密钥**无明文降级**路径。 | 全量枚举写盘凭据点，统一走 safeStorage；`isEncryptionAvailable()=false` 时拒绝写入并提示，禁止明文落盘；迁移完成后删除 plain 字段。 | 在无安全存储环境（mock）下写入被拒绝；grep 无新增明文 key 写盘；迁移后旧明文被清除。 | **是**（审计 + 小修） |
| D2 日志脱敏 | `logger.ts:36` 全量 `sanitizeLogValue`；`loggerSanitize.ts:64` 用 `guardOutbound` `defaultAction:'redact'`，含截断/深度/条数上限；`outboundGuardCore.ts:39` 默认对 export/share/debug-bundle/telemetry 脱敏。 | **低**：主日志通道覆盖良好。 | 把 console/worker/子进程日志也纳入同一闸门；补 `log` 通道到默认脱敏集合。 | 注入 `sk-...`/Bearer/Cookie 的日志落盘为 `***`；workers 日志同样脱敏。 | 部分（补通道） |
| D3 URL / 路径脱敏 | `browserMetrics.ts` 明确不采集 URL/查询串/页面内容；`httpRequest.ts:101` 脱敏敏感响应头；`core/debugBundleCore.ts:22`、`debugBundleEnvCore.ts:38` 过滤 authorization/cookie；`codeCli/redact.ts` 脱敏 Bearer/key。`browserMitmProxy.ts:512` 仍拼接 `pathname+search` 到上游请求。 | **中**：relay/分享/错误上报可能带 query 凭据或内网路径。 | 统一 `redactUrl`（去 userinfo、query、fragment，保留 origin+path 摘要）用于 relay 面板、分享、错误上报、debug bundle；核对 `browserMitmProxy` 日志不落 query 原文。 | 含 `?token=` 的 URL 在面板/日志/分享中显示为已脱敏；内网 IP 不以明文出现。 | **是**（审计 + 小修） |
| D4 PII / trace 内容 | `buildTelemetry.ts:71` 本地 trace `recordInputs:true`（启用时记录输入）；trace 默认关闭、写本地文件（`traceFileWriter.ts`/`LocalTraceWindowSink.ts`）。 | **中**：启用 trace 后输入可能含邮箱/UUID/IP/密钥；文件权限与导出需约束。 | trace 文件目录收紧权限；导出/分享前跑 PII 扫描（邮箱/UUID/IP/凭据）；提供「敏感字段不落 trace」开关。 | 开启 trace 后导出自动脱敏；文件仅当前用户可读（POSIX 0600 / Windows ACL）。 | 部分 |
| D5 遥测默认关闭 | `buildTelemetry.ts:54` 未启用 trace 直接 `return undefined`；下游为本地 trace（本地 sink），未见远程 OTLP exporter。 | **低**：默认不外发。 | 增加回归断言「默认无远程上报/无 exporter」；设置项显式默认 false。 | 单测断言默认禁用；抓包无外发。 | 否（已有，补断言） |
| D6 明文迁移残留 | `secretStorage`/`secretCipher` 有 plain→cipher 迁移逻辑。 | 中 | 迁移成功后立即删除 plain 原文；启动自检发现明文即重加密。 | 迁移后磁盘无 plain 字段；自检通过。 | 部分 |

---

## 5. 命令执行

| # | 现状（证据） | 风险 | 修复动作 | 验收 | 本轮做 |
|---|---|---|---|---|---|
| C1 bash 审批 | `executeCommand.ts:152` 读取 `needConfirm`，默认走确认对话框（`:161-163`）；`isApprovalGated.ts` 无策略快照时 fail-closed 返回需审批；`approvalPolicyStore` 持久化 always-allow。 | **低**：默认需确认且 fail-closed。 | 保持 fail-closed；补危险命令模式（删除、提权、网络下载执行）强制确认，不受 always-allow 影响。 | 无可信策略时任何命令都需确认；危险命令即使用户曾 always-allow 仍提示。 | 部分（危险命令规则） |
| C2 shell 注入 | `executeCommandProcess.ts:165` 由命令字符串构造 `[shell, ...shellArgs, translated]` 后 `spawn`（`:249`），非 `shell:true` 拼接；`translateCommandForShell` 处理 PowerShell 语法。命令本身由模型生成，依赖审批兜底。 | **中**：命令内容不可信时仍会执行；翻译层需防转义错误。 | 审批弹窗展示完整命令 + cwd + shell；禁止把不可信变量拼进命令；对 `&&`/`;`/重定向做 AST 或规则提示。 | 审批 UI 可见完整命令与 cwd；注入样例被标记并要求确认。 | 部分 |
| C3 cwd 参数移除后的路径 | `executeCommand.ts:154` 调用 `resolveExecuteCommandCwd()` 固定工作区，**参数表无 cwd**；`:58` 目录缺失时失败。 | **低**：避免模型任意指定 cwd。 | 断言解析后的 cwd 落在工作区（复用 `securityCore/pathContainmentCore`），越界拒绝；符号链接 realpath 校验。 | 构造越界 cwd 返回拒绝；symlink 指向外部被拒。 | **是**（小修 + 测试） |
| C4 native 执行边界 | bash 经 worker/native；上游 19.4 在 `crates/shell` 强化 execve 语义（空名、内建名冲突、`#!` 解释器缺失按 execve 拒绝）。`natives-matrix.mjs:26` 仍为 `ARM64_FALLBACK_VERSION='19.2.0'`，`:253-260` 版本不一致 fail。 | **中**：未升级 native 前无法用新语义；arm64 回退与 JS 版本偏斜会硬失败。 | 随 native 升级做冒烟：`#!` 缺失、内建名冲突、目录占用；arm64 提供同版 leaf 或 fail-loud 并阻断发布。 | 升级后 bash 危险用例按 execve 语义拒绝；矩阵 `--check` 全绿。 | 否（随升级） |

---

## 6. MCP / 插件

| # | 现状（证据） | 风险 | 修复动作 | 验收 | 本轮做 |
|---|---|---|---|---|---|
| M1 MCP OAuth scope | `McpClientRuntime.ts` 403 insufficient_scope 走 step-up；`:959` 只持久化 origin + scope，不存 token 原文；`mergeStepUpScopes` 合并已授权/广告/挑战 scope。 | **低**：scope 最小化与凭据不落日志较好。 | 校验 scope 只增不减且同源；对 advertised scopes 做上限；审计 `resourceMetadataUrl` 同源。 | 跨源 resource metadata 被拒；scope 不被静默扩大。 | 否（审计） |
| M2 `--ignore-scripts` / remote 安装 | `mcp/transport/index.ts:194` 默认 `command='npx'`；`:216-233` 找不到 npx 时回退 bun 并自动补 `-y`，即**自动下载并执行远程包**。用户新增 MCP 即代码执行。 | **中**：恶意/抢注包、供应链投毒；`-y` 免确认。 | 首次连接或首次安装远程包时要求用户确认；不默认追加 `-y`，或提供「允许自动安装」显式开关；记录包名+来源+版本。 | 新增 npx MCP 首次弹确认；关闭自动安装后不联网拉包；日志有来源记录。 | **是**（默认收紧） |
| M3 remote 安装信任 | `mcpSourceDiscovery.ts:279` workspace 源未信任的 stdio server `skip-pending-trust` 并警告；user 源直接 mount；远程 URL 插件有 `urlGuard.ts`（强制 HTTPS、拒绝私网/本机）、`signature.ts`（Ed25519 + trustedKeys）、`packageIntegrity.ts`、`publisherTrust.ts`。 | **中**：MCP 远程 server 无签名/发布者概念；workspace 非 stdio（HTTP）不走 trust 门。 | 对 workspace 的 HTTP/SSE MCP 也要求确认；远程 MCP 记录来源域名并展示；插件侧保持签名强制。 | 项目内 `.mcp.json` 的 HTTP server 首次需确认；插件未签名不可安装。 | 部分 |
| M4 `__proto__` / 原型污染 | 已防护：`settings/runtimeSettingsNormalizeCore.ts:31`、`featureEnvelope.ts:94`、`preferencesRpc.ts:49`、`mcp/mcpErrorDataSanitizeCore.ts:82`、`accountPoolCore.ts:278`、`subSessionTreeCore.ts:27`、`edgePlaywrightService.ts:72`、`channel-alias.ts`。 | **低**：多入口已过滤，但实现分散，新增入口可能漏。 | 收敛为共享 `safeAssign/safeMerge`（`Object.create(null)` + 黑名单键 + `defineProperty`）；新 JSON 入口必须走它；补 fuzz 用例。 | 统一工具被 settings/MCP/插件入口复用；`__proto__`/`constructor` 注入不污染 `Object.prototype`。 | **是**（收敛 + 测试） |

---

## 7. 发布前安全门禁（Checklist）

> 建议固化为 `publish.yml` 的 `verify` job 前置步骤，任一失败阻断发布。

| # | 门禁项 | 检查方式 | 失败处置 |
|---|---|---|---|
| 1 | 锁文件冻结 | `pnpm install --frozen-lockfile`；worker staging `bun install --frozen-lockfile` | 阻断，禁止发布时解析新版本 |
| 2 | 安装脚本禁执行 | 检查 staging 安装命令含 `--ignore-scripts`；构建日志无 postinstall 输出 | 阻断 |
| 3 | 依赖漏洞审计 | `pnpm run security:audit`（official registry）；critical/high 为 0 或有登记例外 | 阻断 |
| 4 | 许可证审计 | `pnpm run deps:license-audit`；无未登记 copyleft/UNKNOWN | 阻断 |
| 5 | SBOM 覆盖 | `build/legal/sbom.spdx.json` 含 `pi-coding-agent`/`pi-natives-*`/`puppeteer-core` | 阻断 |
| 6 | native 矩阵 | `pnpm run natives:matrix -- --check`（实际发布平台）；arm64 版本一致或 fail-loud | 阻断 |
| 7 | vendored 完整性 | `build/ide/vendor` 与 native 的 sha256 清单与产物比对 | 阻断 |
| 8 | 代码签名 | Windows `signtool verify /pa`；mac `codesign --verify --deep --strict` | 阻断（证书就绪后） |
| 9 | 公证 | mac `spctl -a -vv` / notarize 日志成功，或明确声明不公证 | 阻断（Apple 账号就绪后） |
| 10 | 更新签名校验 | updater 设置 `publisherName` + `verifyUpdateCodeSignature`；未签名包被拒 | 阻断 |
| 11 | 发布清单签名 | `release-manifest.json` 有 Ed25519 签名且客户端验签通过 | 阻断（骨架就绪后） |
| 12 | 日志/URL 脱敏回归 | 单测：`sk-*`/Bearer/Cookie/`?token=`/内网 IP 不落盘、不进面板/分享 | 阻断 |
| 13 | 凭据无明文 | mock 无 safeStorage 时写入被拒；磁盘扫描无明文 key/token | 阻断 |
| 14 | MCP 远程安装确认 | 首次 npx MCP 需确认；关闭自动安装后不联网 | 阻断 |
| 15 | 原型污染 | `__proto__`/`constructor`/`prototype` 注入不污染全局 | 阻断 |
| 16 | 规则自检 | `pnpm run rules:check`（含 localhost 禁令、注释溯源、脱敏） | 阻断 |

---

## 8. 本轮取舍

| 项 | 本轮做 | 落点 | 风险 |
|---|---|---|---|
| staging `--ignore-scripts` | **是** | `bundle-ide-tool.mjs:78/96`、`verify-worker-staging.ts:191` | 少数包依赖 postinstall 产物，需白名单 |
| staging lockfile + frozen | **是** | 同上 + `publish.yml` | 首次生成 lock 可能改变现有解析结果 |
| worker/native SBOM 合并 | **是** | `generate-sbom.mjs` | bun 生态许可证取值需兜底 UNKNOWN |
| 审计接入发布 | **是** | `publish.yml` verify | high 漏洞可能阻塞既有发布节奏，需例外流程 |
| 发布清单 Ed25519 签名骨架 | **是**（密钥另立） | `generate-release-manifest.mjs`/`verify-download-release.mjs` | 旧客户端需忽略签名字段 |
| 凭据 safeStorage 覆盖审计 | **是** | `apiKeyStore`/`secretStorage`/`secretCipher` | 改动面广，需回归 |
| URL/PII 统一脱敏 | **是** | `browser/**`、分享/导出/debug bundle | 可能改变既有展示文本 |
| cwd 工作区断言 | **是** | `executeCommand.ts`/`pathContainmentCore` | 需覆盖 symlink/盘符大小写 |
| MCP 首次安装确认 | **是** | `mcp/transport/index.ts` | 可能增加用户一步操作 |
| 原型污染收敛 | **是** | 共享安全合并工具 | 改动面广，需全入口回归 |
| Windows 代码签名 + publisherName | 否（登记） | 发布链路 | 未签名更新为存量高危 |
| mac 公证 | 否（登记） | `.erb/scripts/notarize.js`/`publish.yml` | 需 Apple 账号 |
| native execve 语义 | 否（随升级） | worker/native | 未升级不可用 |

---

## 9. 风险

1. **更新链未签名（高，存量）**：Windows 无签名、无 `publisherName`、清单仅 sha256，GitHub Release 被篡改即可投递；发布前至少落地签名骨架与 Windows Authenticode。
2. **构建期供应链执行（高）**：staging 裸 `bun install` + 无 lockfile + 发布非 frozen，构建机可被执行任意 postinstall，且产物不可复现。
3. **SBOM 失真（高）**：worker/native 依赖缺席，漏洞与许可证应急响应会漏项。
4. **MCP 远程包自动执行（中）**：默认 `npx` + 自动 `-y` 下载执行，用户的一次「添加 server」即等价于允许远程代码。
5. **脱敏不全（中）**：日志主通道已覆盖，但 relay/分享/错误上报/URL query 与 trace 输入仍需统一脱敏，否则凭据与内网信息可能外泄。
6. **改动回归（中）**：凭据覆盖、URL 脱敏、原型污染收敛、cwd 断言均触及高频路径，需 Jest + UI 实机回归后再交付。
7. **未验证**：本轮未运行 build/package/test，所有结论基于源码与既有测试；落地前须以 `security:audit`、`natives:matrix`、`verify:worker-staging`、Jest 与 13 步冒烟复核。
