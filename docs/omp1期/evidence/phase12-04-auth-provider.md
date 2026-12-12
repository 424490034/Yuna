# 第十二轮 OMP 代码同步 — 轨道 04 · 认证 / 凭据 / 密钥 / 用量 / 账户池

> 上游：`D:\code\oh-my-pi` @ `ec6b512c22`（`v19.5.1-34-gec6b512c22`，交付目标 **v19.5.1**，tag=`1260b674`）
> 下游：`D:\code\me\yuan-platform`（`vite` 分支，AI 运行时落点 `src/main/utils/aiRuntime/`、`src/main/utils/aiHelper/ai/provider/omp/`）
> 区间：`2c974c4c29..HEAD`；tag 后提交仅无争议者登记（见 §5.3）。
> 方式：**只读**。仅执行 `git log/diff/show --stat`、`git describe`，读 `packages/ai/CHANGELOG.md` 与 `packages/catalog/CHANGELOG.md` 的 19.4.2~19.5.1 段；下游仅 grep 与读源码。未改源码、未建 worktree、未跑 build/test。
> 硬约束提醒：下游部分 OAuth/密文能力的分层落点与 OMP 不同（Electron `safeStorage` vs `agent.db`+OS-vault），判定时按「能力是否存在」而非「实现是否逐行一致」。

---

## 1. 变更概览

本轨覆盖 45 个文件、+4131 / −625 行（`git diff --stat`）。核心是 **4 组新能力 + 若干修正**：

| 组 | 主题 | 关键提交 | 主要落点（上游） |
|---|---|---|---|
| A | **借用/外部托管 OAuth 登录** | `0b14ebebad` | `auth/sources.ts`（新增 709 行）、`auth-storage.ts`、`auth/pool.ts`、`auth/types.ts` |
| B | **Google AI Ultra 登录 + 池化月度用量** | `28d999a1b0`、`7d68550689`(tag 后)、`c8e1540739` | `usage/google-ai-ultra.ts`、`registry/oauth/{google-ai-ultra,dpop,google-ai-ultra-consent}.ts`、`auth/{types,pool,usage-cache}.ts` |
| C | **Plan-cap 逐凭证 lane（CoralBricks one-at-a-time）** | `31b472268f`、`1770de4e11`、`7ce6ee9beb`、`8c435cc0ec` | `packages/ai/src/stream.ts`、catalog `rules/auth/coralbricks-subscription.kdl`、coding-agent `daemon/provider-slots.ts` |
| D | **命名密钥 + 粘贴检测重写** | `ed93236f4a`、`18675cc14c`(tag 后)、`60219e0261`(tag 后)、`d890917b2c`(tag 后) | `coding-agent/src/secrets/{detect,id,store,session-secrets,index,settings,provider-stream,wire-aliases,obfuscator}.ts` |
| E | 用量/计费/账本修正 | 见 §1.2 | `auth/{usage,usage-cache,usage-report,resets,refresh,store,blocks,sqlite-credential-store}.ts`、`auth-broker/*`、`auth-gateway/*` |
| F | 凭据密文/主密钥加固 | `a8f4cf89cc`、`21953` 相关 | `auth/{credential-cipher,sqlite-credential-store}.ts` |

**CHANGELOG 认证/用量相关条目摘录**

- `19.5.1`：带 plan 请求上限的 provider 默认以该上限运行于「逐凭证 lane」，不同凭证互不阻塞，且未配置共享 slot broker 时请求仍照常派发（fail-open）。
- `19.4.10`：`AuthStorage.credentials.setSource()` 引入外部托管 OAuth 登录（不落盘、omp 不刷新、不发 broker，临近过期/被拒时回源取新，用量本地探测并与 broker 账户并列显示）；Google（AI Ultra）登录采用 **device-held keys + 7 天授权**，Disconnect 在 Google 侧撤销授权；月度共享额度耗尽时暂停该账户所有 plan 模型，建议改用 Gemini API key 或 Antigravity。
- `19.4.10`：auth gateway Spotlight 支持最大 32 MiB（HTTP/stdio，含 gzip/zstd）；超出请求被 `400 read body failed` 回绝时按 context overflow 处理。
- `19.4.2`：`usage.reports()` 为无用量端点的 provider 估算配额状态；`reservePct` 保护 Anthropic Enterprise/Team 的 Extra Usage。
- `packages/catalog` `19.5.1`：新增 `coralbricks-subscription` provider（`CORAL_SUBSCRIPTION_KEY`/`CORALBRICKS_SUBSCRIPTION_KEY`），plan 允许 **一次一个请求**。

### 1.2 用量/账本修正（E 组）

| 提交 | 内容 |
|---|---|
| `26142f6313` | 把 retry-after 配额拒绝报告为账户用量（`RETRY_AFTER_WINDOW_ID`、`blockUsageReports`） |
| `c8e1540739` | 用量视图拆分 per-model 份额（`UsageModelShare`、`modelUsages`） |
| `1c28e0370f` | 同一毫秒的用量报告视为「spend 之前」（`SpentReset.spentAt` tie 处理） |
| `27f676f3a5` / `85aea9215c` / `bba269f272` | reset 对账：spend 后报告保留、丢失 reset 保留未覆盖限额、剔除已恢复限额 |
| `ff2f4697a4` / `2a`(PR #22144) | broker 配 retry-after 时保留扩展 provider 自身配额 |
| `608f9fb9e0` / `af1231de05` / `d979340d34` | gateway 转发的 usage 不盖 gateway 版本；`reportClientUsage` 保留 signal；broker 客户端/服务端版本交换 |
| `cb67fc9fe6` | `usage.refreshInterval` 支持 off 模式（`setRefreshInterval(null)`） |
| `a8f4cf89cc` | 修 `SqliteAuthCredentialStore.unlock()/rekey()` 持 DB 写锁等 OS vault（keyring 提示可无限期） |

---

## 2. P0（最高优先；安全/正确性不变量）

> 本轮仅 1 项。说明：下游 OAuth 刷新的「并发/多会话竞争」关键正确性（见 §3 备注）**已具备**，未构成 P0 缺口；故 P0 聚焦本轨最具安全敏感度、且若引入必须最先保证不变量成立的「借用登录」能力。

| 编号 | 条目 | 证据（上游） | 下游判定 | 落点 / 说明 |
|---|---|---|---|---|
| **P0-1** | **借用/外部托管 OAuth 登录的安全不变量**：`CredentialSource` 借来的登录仅存活于本进程——**不持久化、不发送给 auth-broker、omp 不刷新**；临近过期/被 provider 拒绝时回源 `fetch()` 取新 token；回源任何失败都视为**临时**（仅 block 一段时间，绝不 disable）；与已存储账户同身份时隐藏借用行（避免重复剪枝删掉存储行）；`coversUsage=false`（用量本机探测）；DPoP 私钥/Kiro secret **永不**进远端快照 | `0b14ebebad`：`auth/sources.ts`（`LentRow`/`SourcedCredentialStore` 覆盖层，id 落在 `[2^52,2^53)` 永不触达 base store）、`auth/types.ts`（`CredentialSource`/`SourcedCredential`/`setSource`/`removeSource`）、`auth/pool.ts`（`setSource`）、`auth-storage.ts`（`SourcedCredentialStore` 组合进 `#compose`，`sources.onChange → pool.reload`）；`auth/types.ts` `RemoteOAuthCredential = Omit<...,"refresh"\|"kiroClientSecret"\|"dpopKey">` | **缺失** | 下游 `OmpCredentialSource`（`aiHelper/ai/provider/omp/credentialGate.ts`）是 ACP 凭据覆盖概念，**不是** `AuthStorage.credentials.setSource`；全仓无 `setSource`/`SourcedCredentialStore`/`lent` 语义。若引入，须对齐本不变量 |

---

## 3. P1（高价值能力，建议纳入 v19.5.1 对齐）

| 编号 | 条目 | 证据（上游） | 下游判定 | 落点 / 说明 |
|---|---|---|---|---|
| **P1-1** | **Google AI Ultra 登录 + 池化月度用量**：浏览器登录用 **device-held DPoP 密钥**（RFC 9449，refresh token 绑定 DPoP key），7 天授权；`Disconnect` 在 Google 侧吊销授权；缺 plan 时显示「plan off」但**不登出**，下次登录重新征得 consent；不合格账户给升级指引；Google 关闭 omp 登录单独上报。用量：`/v1alpha:getUsagePerUserQuota` 单账户查询，**整账户共享月度额度**，`remainingPercentage==0` 才判耗尽（缺失=unavailable 非 exhausted）；2 分钟缓存下限、`onDemandOnly`（从不空闲/推理路径探测）、`retainLastGoodOnFailure:false`；per-model 份额仅信息展示、不参与配额判定 | `28d999a1b0`（`registry/oauth/google-ai-ultra.ts`、`dpop.ts`、`google-ai-ultra-consent.ts`）、`7d68550689`(tag 后)（`usage/google-ai-ultra.ts` 改池化）、`c8e1540739`（`UsageModelShare`）、`auth/types.ts`（`dpopKey`/`dpopNonce`）、`auth/refresh.ts`（保留 `dpopNonce`） | **缺失** | 下游无 `google-ai-ultra` provider、无 DPoP、无 Google 配额查询；OMP 登录仅通用 deviceCode/PKCE（`oauthFlow.ts`/`oauthPkce.ts`/`deviceCode.ts`）。注意登录实现主落点在 `registry/oauth/**`（本轨严格文件集邻接区） |
| **P1-2** | **Plan-cap 逐凭证 lane（CoralBricks one-at-a-time）**：带 plan 请求上限的 provider 默认以 plan 上限运行；lane 以**凭证指纹**（outbound bearer 的 SHA256）分片，不同凭证互不阻塞；进程内 slot 先占、再问跨进程 slot broker；**fail-open**——broker 不在/掉线时本地 lane 仍限额并放行派发，broker 只是尽力而为 | `31b472268f`（`stream.ts`：`ProviderSlotBroker`/`providerSlotScope`/`acquireLocalSlot`/`acquireProviderSlot`/`withProviderInFlightLimit`；`authPolicyFor(provider).maxInFlight`）、`1770de4e11`（catalog `coralbricks-subscription.kdl`、coding-agent `daemon/provider-slots.ts`）、`7ce6ee9beb`、`8c435cc0ec` | **缺失（语义不同）** | 下游有账户池 `core/accountPoolCore.ts`+`ide/subagents/accountPoolService.ts`，语义为「池级 `maxConcurrent`/`maxPerMinute`/`maxPerSession`+轮转」，**不是** OMP 的「逐凭证 plan-cap lane + 跨进程 broker + fail-open」。全仓无 `providerSlotBroker`/`maxInFlightRequests`。若引入 CoralBricks 类 provider 必须补 |
| **P1-3** | **命名密钥（named secrets）+ 粘贴检测重写**：`agent.db` 新表 `user_secrets`，与 auth 凭据共用 OS keychain `CredentialCipher`（AES-256-GCM，无 vault 时回退 0o600 明文）；`@s:` 引用/会话级授权（`SessionSecrets`：仅当前 transcript 授权的值，不随会话镜像外泄）；**粘贴检测**改为「已知凭据模式 + 连接 URL 口令 + 独立高熵 token」，**移除 `KEY=value` 环境变量猜测**（`ENV_ASSIGNMENT_RE` 等删除），并过滤可读文件名/代码标识符/`process.env.X` 属性路径/UUID/十六进制摘要；`secrets.enabled` 由 boolean 改为 `auto/on/off` 三态 | `ed93236f4a`（named secrets + richtext atoms）、`18675cc14c`(tag 后 移除 env 猜测)、`60219e0261`/`d890917b2c`(tag 后 属性路径/环境查找忽略)、`ea065ce409`/`2bcefe72d7`/`d928d5121f`/`40c6aa7754`（可读名/文件名豁免）、`306749dbe1`（跨请求复用扫描）；落点 `secrets/{detect,id,store,session-secrets,index,settings,provider-stream,wire-aliases,obfuscator}.ts` | **缺失（部分基础）** | 下游有 `core/secrets/obfuscatorCore.ts`（obfuscate/replace 双模式）、`secretRegexCore`、`placeholderKeyCore`、`ide/chat/{secretsRedactCore,projectSecretsCore,secretsToolOutputCore,secretsRuntimeRestoreCore}.ts`（项目 `.yuna/secrets.yml`、工具输出脱敏、占位还原）。**无** `user_secrets` 命名存储、`@s:`、粘贴检测（`detectPastedSecrets` 0 命中）、三态开关。**「移除 KEY=value 猜测」是重要正确性经验**（避免把代码/散文误判为密钥） |
| **P1-4** | **用量配额可见性增强**：无用量端点的 provider 用 retry-after 块派生账户用量报告（全部阻塞→exhausted 至 reset，未阻塞兄弟 0%）；`UsageProvider.minRefreshIntervalMs`/`onDemandOnly`；`UsageApi.reports({background})`（状态轮询只读缓存）；`setRefreshInterval(number\|null)`；报告 `version` 字段按 install 落库 | `26142f6313`、`c8e1540739`、`cb67fc9fe6`、`auth/usage.ts`、`auth/usage-cache.ts`、`usage.ts`（`RETRY_AFTER_WINDOW_ID`/`UsageModelShare`/`ClientUsageReport.version`） | **部分（语义不同）** | 下游用量为**本地成本账本**（`ide/stats/{usageJournal*,usageRollup*,costDashboard*}`、`ide/chat/usageStatsService.ts`），**无 provider 配额端点轮询**（无 Claude/Codex/AI Ultra `/usage` 型抓取；`fetchRetryQuotaCore.ts` 仅解析 retry-after）。若要呈现「账户配额」，需新增 provider 用量 provider 层 |

> 备注（非缺口，记录以证 P0 判断）：OMP 修复的「另一会话已轮换 refresh token 时，失败刷新不得 disable 账户（#21428/#22197）」下游**已具等价实现**——`providerTokenRefreshService.ts` 在拿到文件锁后重新读取最新凭据，`latestTarget.refreshToken !== refreshToken` 时直接返回（视作已被他人轮换），且失败落 disable 前校验 `lease.isHeld()`；`core/oauthRefreshLeaseCore.ts` 提供跨进程文件锁串行。故未列 P0。

---

## 4. P2 / P3 / N-A

| 编号 | 条目 | 证据（上游） | 下游判定 | 落点 / 说明 |
|---|---|---|---|---|
| **P2-1** | 流式 provider 输出/SSE 逐帧脱敏 + wire-aliases + obfuscator 重构：模型流式回包中把已结算前缀中的凭据红移，处理跨帧前缀（`sk`/`ghp` 拆帧）不泄漏；`wire-aliases` 规范化 secret 线协议引用；`obfuscateToolResult`/`obfuscateToolArguments` 等新导出 | `ed93236f4a`、`306749dbe1`、`a8fcac2126`/`31eed74f4a`（streamed redacted output）、`secrets/{provider-stream,wire-aliases,message-transform,obfuscator}.ts` | **部分** | 下游 `core/secrets/streamingPrefixRedactCore.ts`（流式前缀脱敏）、`messageTransformCore.ts`（入站占位还原）、`obfuscatorCore.ts` 已覆盖主干；缺 provider-stream 全量 SSE 帧与工具参数/结果双向扩展 |
| **P2-2** | 凭据密文/主密钥加固：`rekey` 改为 **先写 OS vault、再事务重封行**（绝不持 agent.db 写锁等 keyring 提示，#21953）；`user_secrets` 一并重封；失败回滚旧钥，无法回滚时抛 `CredentialRekeyError`（携带旧钥且不进 message/属性，防日志泄漏）；首钥创建用文件锁串行（跨进程） | `a8f4cf89cc`、`21953`、`auth/{credential-cipher,sqlite-credential-store}.ts`（`CredentialRekeyError`/`#openSealedRows`/`createVaultKey`） | **架构不同 / 转 05** | 下游凭据密文走 Electron `safeStorage`（`ide/chat/blobBroker/secretStorage.ts`，`safe:`/`plain:` 前缀），无 `agent.db`+OS-vault master key 与 `rekey`。若迁移到本地 DB 密文需对齐此加密与回滚语义 |
| **P2-3** | auth-broker 版本交换 + 转发用量分流：请求头 `x-omp-version`、响应头 `OMP-Auth-Broker-Version`；agent.db `clients.version` 列；`relayed` 用量（gateway 代其调用方上报）不带版本头、与自身用量分桶；`deviceBound` 账户用量**不代探**（客户端本地探测） | `d979340d34`、`b249279f14`、`608f9fb9e0`、`af1231de05`、`auth-broker/{client,server,remote-store,types,wire-schemas}.ts` | **N/A** | 下游无 auth-broker/gateway（全仓 0 命中）。若将来建设 broker，需同步版本头与 relayed 分桶语义 |
| **P2-4** | auth-gateway Spotlight 扩容与健壮性：最大 32 MiB（HTTP/stdio，`gzip`/`zstd`，stdio `zstd+base64`/`gzip+base64`）；仅对 Spotlight 允许 `content-encoding` CORS；`400 read body failed` 视为 context overflow（触发压缩而非无限重试）；caller-options 分层新增 `reasoningSummary`/`thinkingProgressUpdates`/`onProviderRetry`/`stallSignal`/`dumpRefusals`/`anthropicCacheKeepalive` | `059ba32180`、`2abf672410`(tag 后)、`auth-gateway/{http,stdio,server,caller-options,types}.ts`、`routes/spotlight.ts` | **N/A** | 下游无 auth-gateway |
| **P2-5** | 用量缓存/租赁细节：`guarded-report:` 前缀（>`minRefreshIntervalMs` 的 provider 用户刷新不越最小 TTL）；`refreshMintsLocally(credentialId)`/`supportsCredentialRefreshLease(credentialId)`（hybrid store 本地行用本机 SQLite lease、broker 行用 broker）；`invalidateAfterReset(SpentReset)` 重写快照 | `auth/{usage-cache,refresh,store,blocks}.ts`、`auth-broker/hybrid-store.ts` | **部分 / 细节** | 下游 `oauthRefreshLeaseCore` 仅文件锁，无 hybrid/broker 双 lease 分流；无配额报告 guarded TTL（因无配额层） |
| **P3** | 零散修正：`isOpenAIReasoningEffort` 增 `persistent`；SSE keep-alive 作 ping 帧；`ClientUsageReport.app` 列化；`ensureColumn` 通用化 | `b4245732f1`、`e26b204663`、`af1231de05`、`sqlite-credential-store.ts` | **N/A / 其它轨** | 与认证主线弱相关，归对应轨 |
| **N-A** | Anthropic/OpenAI/Google HTML 错误重试、native audio input、`video_read` 等 | `19.4.10`/`19.5.0` 相关提交 | **N-A** | 非本轨主题 |

---

## 5. 破坏性 / 协议 / 依赖

### 5.1 破坏性变更（仅本轨相关）

1. **`secrets.enabled` 类型变更**：`boolean` → 枚举 `"auto"|"on"|"off"`（默认 `auto`）。布尔消费者需迁移为三态语义（`isSecretsScannerEnabled`/`isSecretsPasteEnabled`）。下游 `resolveSecretTransformSetting` 以 env 字符串判定，形态不同，属需重设计项。
2. **粘贴检测行为收紧**：移除 `ENV_ASSIGNMENT_RE`/`DUMMY_VALUE_RE`/`ENV_REFERENCE_RE`/`MEMBER_ACCESS_RE` 与 `env-assignment` span 类型；`DetectedSecretSpan.kind` 收窄为 `pattern | url-password | high-entropy`。任何依赖 env-assignment 命中的逻辑将失效。
3. **`UsageApi.reports()` 新增 `background`**、`UsageProvider` 新增 `minRefreshIntervalMs`/`onDemandOnly`、`UsageLimit` 新增 `modelUsages`、`ClientUsageReport` 新增 `version`：均为**新增可选字段**，向后兼容，但 broker 线协议（`wire-schemas`）需接受 `modelUsages`。
4. **`CredentialsApi` 新增 `setSource`/`removeSource`**、`UsageApi` 新增 `setRefreshInterval`：接口扩展，非破坏（除非下游复制了 `CredentialsApi` 形状）。
5. **`refreshMintsLocally`/`coversUsage`/`localUsageProviders`/`supportsCredentialRefreshLease` 新 store 钩子**：可选，缺省行为已定义（缺省视为委托/覆盖全部）。
6. **`CredentialRekeyError` 新增导出**（`auth-storage` re-export）：新符号。

### 5.2 协议/线格式

- Broker 请求头 `x-omp-version`（客户端版本，relayed 用量上报**不带**）、响应头 `OMP-Auth-Broker-Version`——旧 broker 忽略未知头即可，旧 schema 仍接受 `Omit<ClientUsageReport,"version">`。
- `modelUsages: {modelId, usedPercentage}[]` 进入 `usageLimitSchema`（broker wire）。
- Spotlight HTTP `content-encoding: gzip|zstd`；stdio 帧 `encoding: "zstd+base64"|"gzip+base64"`；上限 32 MiB。
- `RemoteOAuthCredential` 明确剔除 `refresh`/`kiroClientSecret`/`dpopKey`——远端快照永不携带可再铸 token 的密钥。

### 5.3 依赖 / tag 后提交（仅无争议登记）

上游 HEAD 位于 `v19.5.1` tag 之后 34 个提交。本轨 tag 后、且**无争议**（独立完整、非 fixup）的提交：

| 提交 | 说明 | 处置建议 |
|---|---|---|
| `7d68550689` feat(usage): switched google ai ultra to pooled monthly usage | AI Ultra 由逐模型查询改整账户池化月度额度（P1-1 一部分） | 登记，归入 P1-1 |
| `18675cc14c` fix(secrets): removed env-assignment guessing from paste detection | 移除 KEY=value 猜测（P1-3） | 登记 |
| `60219e0261` fix(secrets): ignored property paths in pasted env assignments | 忽略属性路径（P1-3） | 登记 |
| `d890917b2c` fix(secrets): stopped flagging env lookups in pasted code as secrets | 环境查找不入密钥（P1-3） | 登记 |
| `2abf672410` fix(ai): honored summary levels and effort none in responses gateway | gateway 选项（P2-4，下游无 gateway） | 登记为 N/A 参考 |

依赖：本轨无新增运行时依赖（crypto 用 `node:crypto`；SQLite 沿用既有；zstd 由既有工具提供）。**无 lock 文件改动**进入本轨文件集。

---

## 6. 测试与验收建议

上游本轨新增/改动测试（供下游落地时对照，不在此执行）：

- `packages/ai/test/`：`provider-inflight.test.ts`（plan-cap lane，+390 行）、`google-ai-ultra-usage.test.ts`、`auth-storage-usage-cache.test.ts`、`auth-broker-{wire,local-providers}.test.ts`、`api-key-validation.test.ts`。
- `packages/coding-agent/test/`：`secrets-detect.test.ts`（高熵/文件名/代码标识符豁免）、`provider-slots-module.test.ts`（daemon lane）、`input-controller-smart-paste.test.ts`。
- `packages/catalog/test/`：`coralbricks-provider.test.ts`。

下游验收（强制 jest）建议覆盖：

1. **P1-3 粘贴检测**：`detectPastedSecrets` 对「`os.environ.get(...)`/`process.env.X`/`std::collections::HashMap`/`__builtin_ia32_pmovmskb128`/UUID/十六进制摘要/文件名/非 ASCII 散文」**不**命中；对独立高熵 token、`scheme://user:pass@host`、已知前缀（`sk-`/`ghp_`）命中；`KEY=value` 不再命中。
2. **P1-1 用量**：AI Ultra 单账户查询；`remainingPercentage` 缺失→unavailable（非 exhausted）；`==0`→暂停全部 plan 模型；`onDemandOnly` 下状态轮询/凭据选择不触发请求。
3. **P1-2 lane**：同凭证并发=1（CoralBricks）、不同凭证互不阻塞、无 broker 时仍派发（fail-open）、abort 时释放 slot。
4. **P0-1 借用登录**（若引入）：借用行不落 base store、不进 broker 快照、不调 omp 刷新、回源失败仅临时 block；与存储账户同身份时隐藏借用行。
5. **回归**：多会话共享 refresh token 时，失败方不得 disable 已被对方轮换的账户（下游现有 `refreshAndPersistLocked` 重读逻辑）。

---

## 7. 风险与待决

1. **P1-1/P1-2 是否纳入本期**：Google AI Ultra + DPoP 与 CoralBricks plan-cap lane 依赖 catalog provider 与（AI Ultra）真实订阅账户；下游 catalog 是否已/计划引入这些 provider 需 Sir 决策（否则为「有框架无 provider」）。
2. **P1-3 命名密钥与下游 secret 体系融合**：下游是「项目 `.yuna/secrets.yml` + 工具输出脱敏 + 流式前缀脱敏」，OMP 是「`agent.db user_secrets` + `@s:` 会话授权 + 全局命名」。两套并存还是迁移需明确；三态 `secrets.enabled` 与下游 env 开关需统一。
3. **P0-1 借用登录是否引入**：若无 auth-broker 计划，借用登录的价值场景（CLIProxyAPI/vault 外部刷新）可能不存在，可暂缓；但若引入，安全不变量必须成组实现，不得只做一半（例如只做 list 不做「不刷新/不落盘」）。
4. **P2-2 密文架分歧**：下游 `safeStorage` 与 OMP `agent.db`+OS-vault 不可简单叠加；`rekey`/`user_secrets` 重封仅在迁移到本地 DB 密文时成立。与 phase11 结论一致（转 05）。
5. **P2-3/P2-4 broker/gateway**：下游当前无，若未来建设，版本头与 relayed 分桶、Spotlight 32 MiB 与 `400→context overflow` 需一并纳入。
6. **语义差异陷阱**：下游 `accountPoolCore` 的「池级并发/每分钟/每会话」与 OMP「逐凭证 plan-cap lane」名称相近但语义不同，落地时不得把账户池限制当作 plan-cap lane 复用，否则会误阻塞不同凭证。

---

## 8. 建议摘要

- **P0=1**：借用登录（`CredentialSource`/`SourcedCredentialStore`）安全不变量——下游缺失；建议先决策是否引入，引入则整组实现。
- **P1=4**：Google AI Ultra（DPoP/7 天/池化月度用量）、plan-cap 逐凭证 lane（fail-open）、命名密钥+粘贴检测重写、用量配额可见性——下游均缺或仅部分；按 provider 与产品优先级排序推进。
- **P2=5**：流式输出脱敏扩展、密文 rekey 加固、broker 版本交换、gateway 扩容、用量缓存/租赁细节——多为「下游无对应宿主或架构不同」，按需/随宿主建设同步。
- **N/A**：broker/gateway 专有、HTML 错误重试、audio/video 等归他轨。
- **关键不变式**：任何凭据外发（broker/gateway/远端快照）必须剔除 `refresh`/`dpopKey`/`kiroClientSecret`；借用登录失败只 block 不 disable；plan-cap lane 无 broker 时 fail-open 且仅本地限额；粘贴检测不得用 `KEY=value` 猜测。
- **待决（Sir）**：①是否纳入 Google AI Ultra / CoralBricks；②命名密钥与下游 secrets 的融合或迁移；③是否建设 auth-broker/gateway（决定 P2-3/P2-4 归属）。
