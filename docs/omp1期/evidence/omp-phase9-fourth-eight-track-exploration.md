# 第九期第四轮八路探索：协议、宿主、OAuth、夹具、Registry、Skills 安装、插件规范

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5`。
> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`。
> 时间：2026-11-23。
> 方式：8 路只读并行；含公开匿名 API 探测。代码结论附 `file:line`，协议结论附官方 URL。
> 用途：补充 [57-第九期Skills与MCP载入与自主发现安装设计](../57-第九期Skills与MCP载入与自主发现安装设计.md)，并修正第三轮证据中的插件规范表述。

---

## 1. 八路任务与主结论

| 探索线 | 主结论 | 影响 |
|---|---|---|
| MCP 协议状态机 | 最新正式版 2026-07-28：无 initialize、每请求 `_meta`、`server/discover` 必实现、MRTR、`-32020/-32021/-32022` | host 必须按新协议校验，不能只移植旧 handshake |
| MCP host 回灌 | 上游有 public identity、era 7 天复探、SQLite WAL v2、cacheScope、snapshot/restore；本仓均为简化版 | 先回灌 store/contract，再 endpoint/link |
| MCP OAuth | 本仓存在 fail-open：safeStorage 不可用明文、clientInfo 含 secret 明文、state 可跳过、无 profile | **新增 P0 安全项** |
| MCP 配置夹具 | 9 类输入形态、约 46 例；JSONC/TOML/YAML/数组/简写/deeplink 边界必须 golden 化 | 归一化测试可直接开工 |
| Registry 实测 | Official/npm/PyPI 匿名稳定；GitHub 60/h；ClawHub 游标异常；skills.sh/Glama 401；Smithery 不稳 | 接入优先级可落定 |
| OMP Skills 边界 | 预去重超集、rawName 命名、realpath 登记时机、include/manual 顺序是高风险点 | 单管线实现需按算法级复刻 |
| Skills 安装安全 | OMP 有 SRI/tar 校验，但删旧目录早于 rename、无签名者比较、无回滚；本仓仅 SKILL.md 哈希 | 安装底座必须重做关键几步 |
| Agent Plugins 1.0 | 核心 schema 只有 `skills/`、`mcp.json`、`extensions`；`contributes` 只能放扩展命名空间 | 修正第三轮的非标准变量与表述 |

---

## 2. MCP 协议 2026-07-28 与 OMP 状态机

### 2.1 版本

| 版本 | 关键变化 |
|---|---|
| 2024-11-05 | 初始；HTTP+SSE |
| 2025-03-26 | Streamable HTTP；`Mcp-Session-Id`、GET 流、DELETE、`Last-Event-ID` |
| 2025-06-18 | 结构化输出；无 `MCP-Protocol-Version` 头 |
| 2025-11-25 | `initialize` 末代；tasks 实验、URL elicitation、icons |
| **2026-07-28** | **无会话/无 initialize**；每请求 `_meta` 带版本+能力；`server/discover` 必实现；MRTR；`resultType`；`subscriptions/listen`；移除 ping/logging.setLevel/roots.list_changed；tasks 转扩展 |

### 2.2 现代请求

- 每请求 `_meta` 必带 `io.modelcontextprotocol/protocolVersion` 与 `clientCapabilities`；缺失/非法 → `-32602`（HTTP 400）。
- `server/discover` 返回 `supportedVersions/capabilities/instructions/ttlMs/cacheScope`。
- MRTR：`tools/call`、`prompts/get`、`resources/read` 可返回 `resultType:"input_required"` + `inputRequests`/`requestState`；客户端用新 id 重试并回传 `inputResponses`。
- 取消：stdio 发 `notifications/cancelled`；HTTP 关响应流即取消。
- 进度：`progressToken` 唯一，`progress` 递增，完成后停止；超时可用进度续期但须有硬上限。

### 2.3 版本协商错误

| 码 | 含义 |
|---|---|
| `-32020` | HeaderMismatch，HTTP 400 |
| `-32021` | MissingRequiredClientCapability，`data.requiredCapabilities`，HTTP 400 |
| `-32022` | UnsupportedProtocolVersion，`data:{supported[],requested}`，HTTP 400 |
| `1001` | 本仓/OMP host 本地错误 |

规范回退：

- stdio 先 `server/discover`；`-32022` → 按 `supported` 换版本重试，**不回退 initialize**；其他错误/超时 → legacy。
- HTTP 先发 modern POST；400 且 body 为现代错误 → modern；400/404/405 非现代 body 或 JSON-RPC 错 → initialize；鉴权/网络错误直接上抛。

**OMP 偏差**：`-32022` 且 `supported` 含 legacy 时回退 initialize（`peers.ts:884-889`，测试 `upstream-http.test.ts:550`），与规范“不要回退”存在张力；且未实现“按 supported 选版本后现代重试”。

### 2.4 OMP host 不变量

- public identity：`mcpPublicIdentity` 只含 transport+url（`contract.ts:134-159`），用于 era 与 `cacheScope:"public"`。
- era：modern 永久命中；legacy 7 天复探（`endpoint.ts:346-352`、`store.ts:31`）。
- unit：modern 全会话共享；legacy 每 manager（`contract.ts:165-168`）。
- lease：`attach` 取租约，`release` 幂等；最后一个释放后 idle/stop（`endpoint.ts:1247-1274`）。
- store：SQLite WAL v2，`eras`/`results` 两表；busy_timeout、损坏删档重建、30 天清理（`store.ts:18-25,85-147`）。
- cache：仅 cacheable 且 `resultType==="complete"`；`cacheScope` 选 identity/public；list 差异失效其余页；stale-ok/no-store/剥离 `_meta`。
- crash guard：30s 内 5 次 → 拒 30s，附最后输出；restart 清历史并失效列表（`endpoint.ts:70-75,1059-1089`）。
- roots：legacy `roots/list` 用最近服务请求的 link；link 每次 attach 主动上报。
- restore：snapshot 含 spec/era/name/idleMs/peer child state；module.restore 用 adoptChild 接管进程。

### 2.5 本仓 host 缺口

| 项 | 本仓 | 后果 |
|---|---|---|
| store | `host/store.ts` 原子 JSON；`clearEra` 无条件删；era 无 7 天复探 | daemon+local 互相覆盖；token 刷新即重探 |
| era key | `local.ts:144`、`daemonModule.ts:52` 用 `mcpIdentity` | 含凭据，凭据变化失效 |
| endpoint | 不校验 `_meta.protocolVersion/clientCapabilities`；无 `subscriptions/listen`；无 `inputResponses` 绕过；无 public cacheScope；失效不 supersede flight | 不符合 2026-07-28 |
| link | 固定 `AbortSignal.timeout`，无 progress 续期/硬上限；请求不带 `requestMeta`；无 generation 重连、无 auth/32022 recovery | 严格 host 会拒；断链无法恢复 |
| daemon | 自建 resolveEra，无并发去重/复探/abort；dispose 不等 probe；restore 不接管 peer | 生命周期不可靠 |
| bridge | `cwd=process.cwd()`；写死 `requestIdFormat`；不设 headerPolicy | 多工作区/凭据错误 |
| 集成 | `McpClientRuntime` 仍走 SDK Client；host 仅测试/daemon 引用 | 孤儿实现 |

回灌顺序：

1. store/contract：补 `mcpUnitPolicy`、public era 键+7 天复探、`clearEra(key,era)`、schema v2；旧 `McpClientRuntime` 不动。
2. peers/endpoint：snapshot/restore、listen、cacheScope/supersede/list-diff、crash/idle/roots。
3. link：requestMeta、generation 重连、auth/32022 recovery、attach 上报 roots。
4. bridge + `legacy|host|auto` 门面接入 `McpToolAdapter`。

---

## 3. MCP OAuth 与凭据安全

### 3.1 发现流程

```text
401 + WWW-Authenticate
 → PRM: GET /.well-known/oauth-protected-resource{path}（同源才采纳）
 → authorization_servers[0]
 → AS metadata: oauth-authorization-server | openid-configuration（issuer 必须匹配）
 → 静态 client | DCR
 → PKCE S256 + state + redirect_uri(127.0.0.1) + resource + 最小 scope
 → 浏览器授权 → loopback 校验 state → code
 → token POST(code+verifier+client_id+resource)
 → 401/403 只刷新一次，成功 detach→attach
```

本仓走 SDK 1.32.2 `auth()`（`McpClientRuntime.ts:854`），额外持久化 `authResourceHint`（`:787-813`）；OMP 自建 `oauth-discovery.ts` 多路径探测。

### 3.2 本仓 P0 安全缺口

1. **safeStorage fail-open**：不可用时明文返回 token/codeVerifier（`storage.ts:31-50`），应失败关闭或仅内存。
2. **clientInfo 明文**：`clientInfo` 不加密（`storage.ts:54-59`），DCR 下发的 `client_secret` 明文落盘。
3. **key 仅 URL**：`md5(baseUrl)`（`McpClientRuntime.ts:689/778/801/919`），同 URL 不能多 profile/tenant；OMP 用 `profile:<profile>:<url>`。
4. **state 可跳过**：`expectedState=null` 时跳过校验（`callback.ts:56-62`），且无 `iss`（RFC 9207）防 mix-up。
5. **resource/scope 未最小化**：`selectAuthResource` 生产未调用；scope 未声明时回退全量 `scopes_supported`。
6. **daemon 无 OAuth**：`daemonModule.ts` 无 auth provider/storage；`bridge.ts:42` 只透传 headers，token 不注入。
7. **无 RFC 7009 撤销**：仅本地清 token；无 refresh skew/轮换持久化保证。

### 3.3 错误分类

| 类别 | 例子 | 动作 |
|---|---|---|
| definitive | invalid_grant/invalid_token/revoked/400/401/403 | 清 token，不重放 |
| transient | 429/5xx/网络/未知 | 保 token，原身份重试一次 |
| interaction-required | 无 refresh_token/静默失败 | 401 清 token |
| cancelled | 用户取消 | 不接管 |

### 3.4 测试矩阵

静态 client；DCR 成功；DCR 403 `unapproved_client`；refresh `invalid_grant`；refresh 429/5xx；401 仅重试一次；跨源重定向剥离头 + 非 GET 拒绝；refresh_token 轮换持久化；撤销后无 token 重放；state 缺失/不匹配；PRM 跨源拒绝；scope 最小化；safeStorage 不可用拒绝；多 profile 同 URL 隔离。

---

## 4. MCP 配置夹具

### 4.1 9 类输入形态

| # | 形态 | 合法夹具 | 边界 |
|---|---|---|---|
| 1 | `mcpServers` map | stdio、http | JSONC 注释/尾逗号；url 无 type；重复键 |
| 2 | 顶级 `servers` | stdio、http | enabled/disabled 冲突；空 command；`mcpServers`+`servers` 并存 |
| 3 | `context_servers`（Zed） | stdio、url | command 字符串无 args；header 大小写；无 cwd |
| 4 | `extensions`（Goose） | stdio、streamable_http | env 别名；timeout 秒；不支持 SSE |
| 5 | `mcp.servers`（OpenCode） | local 数组、remote | argv 合并；Windows `.cmd`；分段 timeout |
| 6 | TOML `[mcp_servers.x]` | basic、inline | 引号点号键；相对 cwd；`http_headers` |
| 7 | YAML 数组（Continue） | stdio、remote | 多文档；超长名称；同名 |
| 8 | 单 server 简写（Warp） | command、url | 同时含 command 与嵌套键；同名不同内容；working_directory |
| 9 | CLI/deeplink | base64 map、CLI token | 坏 payload；数组缺 name；Windows 引号；重名 |

### 4.2 Canonical 与诊断

```json
{
  "id": "workspace:.mcp.json#filesystem",
  "name": "filesystem",
  "canonicalName": "filesystem",
  "source": {"kind":"workspace_file","path":".mcp.json","profile":"claude-code","scope":"project"},
  "transport": "stdio",
  "command": "npx",
  "args": ["-y","@modelcontextprotocol/server-filesystem","."],
  "cwd": "D:\\repo",
  "shell": "none",
  "env": {"TOKEN":{"fromEnv":"MCP_TOKEN"}},
  "url": null,
  "headers": {},
  "timeoutMs": 60000,
  "enabled": true,
  "trust": "pending",
  "tools": {"allow":[],"deny":[],"autoApprove":[]},
  "raw": {"timeout":60000,"timeoutUnit":"ms"},
  "diagnostics": [
    {"code":"pending_trust","severity":"warn","field":"transport","message":"workspace stdio 未信任"}
  ]
}
```

诊断码：`parse_error`、`ambiguous_transport`、`unsupported_field`、`disabled`、`shadowed`、`pending_trust`。

本仓现状：`workspaceDiscoveryCore.ts:73` 仅 `mcpServers/servers/mcp.servers`；`:143` strict `JSON.parse`（不支持 JSONC）；`mcpTimeoutCore.ts:21` 默认 60000ms；`mcpSourceDiscovery.ts:198` 有 disable/trust。

### 4.3 测试目录

```text
src/main/utils/aiRuntime/mcp/__tests__/normalize/
  fixtures/shapes/{map,servers,context-servers,extensions,mcp-dot-servers,toml,yaml-array,shorthand,deeplink}/
  fixtures/expected/{canonical,diagnostics}/<caseId>.json
  fixtures/profiles.ts
  helpers/loadCase.ts
  normalize.<shape>.test.ts          # 每文件 ≤250 行
  normalize.precedence.test.ts
  normalize.canonical.test.ts
  normalize.regression.test.ts
  normalize.idempotence.test.ts
```

命名：`caseId = <shape>.<scenario>.<legal|edge>`；输入 `<caseId>.input.{json,toml,yaml,txt}`；golden 独立，不用巨型快照；约 46 例。

---

## 5. Registry 匿名实测（2026-11-23）

| 端点 | 码 | 认证 | 关键字段 | 限制 | 结论 |
|---|---|---|---|---|---|
| `registry.modelcontextprotocol.io/v0.1/version` | 200 | 无 | version、git_commit、build_time | — | 接入 |
| `/v0.1/servers?search=&version=latest&limit=` | 200 | 无 | `servers[].server`、`_meta.official` | `nextCursor`；limit≤100（1000→422） | 接入 |
| `/v0.1/servers/{name}/versions` | 200/404 | 无 | 版本列表 | 无 | 接入 |
| npm search/latest | 200 | 无 | `dist.integrity`、`signatures[]` | 未见 RateLimit | 接入 |
| PyPI JSON | 200 | 无 | version、requires_python、digests | CDN | 接入 |
| GitHub releases | 200 | 无 | `assets[].digest`、size | 60/h/IP | 接入（缓存） |
| ClawHub `/api/v1/skills` | 200 | 读匿名；写 Bearer | slug/summary/versions/stats | 文档 3000/min；游标实测未推进；limit=2 异常 | 仅导入 |
| skills.sh `/api/v1/skills` | 401 | Vercel OIDC | `authentication_required` | — | 跳过 |
| Glama `/api/mcp/v1/servers` | 401 | API Key | `unauthorized` + 署名 | — | 跳过 |
| Smithery `/servers` | 200 | 无 | servers/pagination | `q` 500；偶发超时；total 20743 | 仅导入（不稳定） |

实测片段：

```text
GET /v0.1/version -> 200 {"version":"1.8.15","build_time":"2026-11-22T22:06:30Z"}
GET /v0.1/servers?search=github&version=latest&limit=2 -> 200
GET /v0.1/servers?...&limit=1000 -> 422 "expected number <= 100"
npm /-/v1/search?text=mcp&size=3 -> 200 total=144132
npm @playwright/mcp@latest -> dist.integrity=sha512-... signatures=2
PyPI /pypi/mcp/json -> 200 version=2.3.0, sha256=...
GitHub rate_limit -> 60/h
ClawHub /api/v1/skills -> 200 nextCursor=...
skills.sh -> 401 authentication_required
Glama -> 401 unauthorized
Smithery -> 200 totalCount=20743；?q=github -> 500
```

结论：

- 主发现源：Official Registry + npm + PyPI；GitHub Releases 兜底但需缓存。
- ClawHub 可只读目录导入，不依赖其游标/限流承诺。
- skills.sh、Glama 匿名不可用；如接入必须配置 OIDC/API Key 并确认署名合规。
- Smithery 可读但稳定性不足，仅导入。

---

## 6. OMP Skills 边界算法

### 6.1 预去重超集

- `loadImpl` 按 provider priority 收集 `allItems`（`capability/index.ts:210-283`），按 `capability.key`（skill.name）首胜去重（`:286-333`），返回 `all = allItems - suppressed`（`:351`）。
- `result.all` 仍含首胜落败副本与来源关闭行；但 `disabledExtensions` 用 `skill:<rawName>` 挡掉的行不进 `allItems`（`:248-254`）。
- `skills.ts` 用 `result.all` 做超集（`:386-391`），`admit` 对同名完整碰撞（`:406-449`）。

低优先级副本参与碰撞的条件：在 `result.all`、来源启用、raw 名未被 `skill:` 禁用/ignored、未被 realpath 去重。

### 6.2 realpath / 全等 / 命名

- realpath 三批并行：provider、custom、managed；只有 admit 成功才登记 `realPathSet`（`:482-483,548`），被过滤副本不占路径。
- 全等 = `body === body && deepEquals(frontmatter, fm)`（`:174`）；全等则删除并撤回 `available as` 警告（`:424-430`）。
- 优先级：installed 让位 authored（`:177,201-207`）；custom 盖 provider（`:171-177`）；其余先入者胜。
- 顶替名用 `rawName` 而非当前名：`` `${bareEntry.namespace}/${bareEntry.rawName}` ``，从 2 起 `~n`；遇到占位者与候选全等则停止（`:180-182`）。
- 新候选：`` `${namespace}/${name}` `` 从 2 起 `~n`（`:197-200`）。

### 6.3 过滤顺序

1. raw 名：`skill:` 禁用 → `isSourceEnabled` → `ignoredSkills` glob（`:376-391`）。
2. 碰撞解析。
3. 最终名：`disabledSkillNames`、`matchesIgnorePatterns`（`:422`）；失败即 return，不执行 dropped/displaced。
4. include 只对最终名一次（`:611`）；managed 例外，include 作用在 raw（`:564`）。
5. manual：优先 `admitted.get(finalName).rawName`，否则 finalName；命中 `hide=true`（`:612-620`）。

### 6.4 祖先与描述

- native：`getAncestorDirs(cwd, repoRoot ?? home)`；天花板 `{homedir,tmpdir,/tmp,/var/tmp}` 先判后 push；再判 stop、fs 根（`builtin.ts:81-98`）。
- claude 自写循环，仅跳过 `current === ctx.home` 字符串相等（`claude.ts:204-220`）；agents skip home，逐层 `.agent`+`.agents`。
- 全程词法 dirname，不 realpath；扫描接受 symlink 目录、跳过 `.` 开头；无 containment。
- 描述键 = sha256(模板 ‖ name ‖ description)；不可用记忆键 `key:v2:<provider/id>`；单飞按 `store.path:key`；并发 4；仅 `SkillDescriptionLengthError` 落不可用记忆。
- `skill://` 先词法 baseDir 前缀，再 containRoot realpath；未知技能 2s 节流重发现，总预算 5s；ENOENT 重定位一次。

### 6.5 十个易错点

1. 用 `result.items` 而非 `all` 当超集。
2. realpath skip 处先登记路径。
3. 只比 body 不比 frontmatter。
4. 用当前名而非 rawName 建 `~N`。
5. 碰撞前就按 final 名过滤。
6. custom/managed 顺序错位。
7. `enabledAuthoredNames` 未扣 `skill:`/ignored。
8. home 跳过用字符串相等而非 normalize。
9. 非 LengthError 写入不可用记忆。
10. 未知名重发现无限流。

---

## 7. Skills 安装与供应链

### 7.1 Skillshare schema

```jsonc
// skills.json
{ "skills": { "@scope/name": "<semver range | exact | dist-tag>" } }
// skills.lock.json
{ "version": 1,
  "skills": { "@scope/name": {
    "version": "1.2.3",
    "integrity": "sha512-<base64 tarball SRI>",
    "resolved": "/api/v1/skills/@scope/name/versions/1.2.3/tarball"
  } } }
```

- store 路径 `<config>/skillshare/@scope/name/<version>`；标记文件 `.skillshare-integrity` 最后写。
- SRI 只对 tarball 字节；wire 的 `SkillFile.sha256` 安装侧不校验。
- exact 命中即用（即使 yanked）；dist-tag 直取；range 取最高非 yanked；yank/deprecate 仅 warning。
- 同版本不同摘要硬错误；应用期仅字符串等值比较。
- **无密码学签名**；`SkillProvenance` 仅展示，更新时不比较 publisher。
- 无回滚；回滚 = 重新 install 精确版本（需 registry 仍在）。

### 7.2 下载/校验/原子替换

| 步骤 | 失败行为 |
|---|---|
| store 标记 SRI 相同 | no-op |
| 下载 tarball | 网络错误抛错，无落盘 |
| sha512 不符 | 抛 integrity mismatch，store 空 |
| gunzip+tar | 拒绝绝对/`\`/NUL/`.`/`..`/重复/非普通文件/坏校验/截断 |
| 保留路径/缺 SKILL.md | 抛错，未创目录 |
| mkdtemp+`wx`+chmod | 失败 rm staging |
| `rm -rf dir` → rename | EEXIST 且标记匹配视为并发胜出；否则抛错 |

**隐患**：先删旧目录再 rename；rename 失败且 catch 删 staging，旧版本丢失。

### 7.3 本仓差距

- 来源：ClawHub CLI→git clone、git、zip、directory；无 registry/tarball、无 dist-tag/yank/版本求解、无 lock。
- 哈希：只哈希 `SKILL.md` SHA-256（`SkillInstaller.ts:126-131`）；`computeDirectoryHash` 未用。
- SRI：`skillIntegrityCore` 仅安装后自校验；lock 解析/序列化是死代码。
- 目标存在即拒绝安装（`SkillService.ts:589,623,648,680,701`）；无原地更新。
- 备份：单代 `.bak`；回滚失败静默吞（`SkillInstaller.ts:104-108`）。
- 锁：仅进程内 Mutex；无跨进程锁；zip 用固定 `.temp-install`。
- 命令注入：`execSync(\`clawhub install "${slug}"\`)`（`SkillService.ts:596`）。
- zip：有 path.relative 防 slip，但未 reject symlink 条目、未 lower-case 去重、`totalSize` 先写后判。

### 7.4 Jest 夹具

1. 篡改 SRI → mismatch 且 store 空。
2. tar 条目 `/etc/x`、`../x`、`a\b`、NUL、`.`。
3. 重复条目（同路径、`./a` vs `a`）。
4. 超限：>1000 文件、>20MB、>255 路径。
5. yanked exact 可装+warning；range 跳过 yanked。
6. 降级、lock 缺条目、store 缺失恢复。
7. 回滚失败：rename 前删旧、EEXIST 标记不匹配、部分写 staging。
8. 脚本：非 TTY 拒装、`--yes`、decline。
9. 大小写碰撞 + 大小写不敏感 FS 模拟。
10. 本仓 `.bak` 恢复、SRI 拷贝不一致、zip `..`/Symlink。

P0：整目录哈希替代单文件哈希；`execSync`→`execFile`；mkdtemp 替代固定临时目录；OMP 原子替换改为 rename 旧→.old 成功再删；更新比较 publisher/provenance。

P1：跨进程 lock；条目 lower-case 去重 + realpath；多代备份/rollback API；yank/deprecate 测试；tarball SRI 或下载物 SHA-256。

---

## 8. Agent Plugins 1.0 规范修正

### 8.1 核心 schema

| 字段 | 约束 |
|---|---|
| `$schema` | 必填，精确 `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`；加载期禁止联网取 schema |
| `name` | 必填，1–64，小写字母/数字/`.`/`-`，首尾字母数字，禁 `--`/`..` |
| `version` | 可选字符串，建议 SemVer，非 SemVer 不拒载 |
| `description/author/homepage/repository/license/keywords` | 可选；`author` 仅 name/email/url |
| `extensions` | 可选对象：反向域名 key → 客户端自定义数据 |
| `contributes`/`permissions`/`userConfig`/`dependencies`/`activation` | **1.0.0 无这些顶层字段**；未知顶层字段报告并忽略，其余违规致命 |

组件只有两类：**Skills 与 MCP Servers**。工具/命令/钩子/Agent/LSP 一律归 `extensions`。

### 8.2 默认发现

- `skills/`：仅扫描直接子目录中含 `SKILL.md`，不递归更深；单条不合规跳过。
- `mcp.json`：根固定文件；顶层仅 `$schema` + `mcpServers`；`stdio`/`streamable-http`/`sse` 三变体闭合。
- 缺失不报错；存在但类型不对 → 该类型失效，其余继续。
- **1.0.0 无 contributes，不能覆盖固定位置**。显式路径仅存在于客户端格式：Claude `skills` 追加，`commands/agents` 替换，`hooks/mcpServers/lspServers` 合并。

### 8.3 路径变量

| 变量 | 归属 | 范围 |
|---|---|---|
| `${PLUGIN_ROOT}` | 1.0.0 | 仅 stdio 的 `args`、`env` 值、`cwd`；不展开 `command`/env 键/URL/headers；单次非递归 |
| `${PLUGIN_DATA}` | 1.0.0 | 同上；客户端创建、可写、跨更新保留；`env` 不得声明这两个键 |
| `${WORKSPACE_FOLDER}` | **非规范** | Claude 用 `${CLAUDE_PROJECT_DIR}`；VS Code 1.0 仅 PLUGIN_ROOT/DATA |
| `${USER_CONFIG.*}` | **非规范** | Claude `${user_config.KEY}`；非敏感入配置，`sensitive` 入凭据库 |

### 8.4 安全与本仓差距

- 包内 containment：所有包路径 `realpath` 后仍在根内；symlink 指向根外必须拒绝；仅 `path.relative` 不够。
- 规范不定义安装期脚本；客户端不得默认执行 npm `postinstall`。
- 规范无 permissions/secret 机制；`env`/`headers` 是明文包数据，禁止塞凭据。
- 本仓：`pluginFs.ts:72-80` 无 `$schema` 识别/校验；自有清单与 1.0 闭合 schema 不兼容；MCP 仅 codex `mcpServers` 字符串声明，不支持根 `mcp.json`；`loadPluginLspConfig.ts:63-103` 任意 `${VAR}` 递归展开；containment 仅词法（`pluginMarkdown.ts:76-84`、`pluginFs.ts:177-180`）；冲突裁决无插件名命名空间。

### 8.5 修正第三轮 manifest

第三轮证据把 `contributes` 放在 `extensions["com.yuna"]` 内，这一点符合 1.0.0 的扩展位；需要修正的是“标准核心字段”和变量表述：

- 标准核心保留 `$schema/name/version/description/author/license/keywords/extensions`。
- `contributes`/`permissions`/`userConfig`/`dependencies`/`activation` 不是标准顶层字段；只能作为 `extensions["com.yuna.ide"]` 内的客户端私有数据。
- `skills/` 与 `mcp.json` 走标准默认发现；不再把 `contributes.skills/mcp` 描述成标准字段。
- `${WORKSPACE_FOLDER}`、`${USER_CONFIG.*}` 不是 Agent Plugins 1.0 变量；标准仅 `${PLUGIN_ROOT}`/`${PLUGIN_DATA}`，前两者标记为本仓/Claude 扩展。

---

## 9. 对前几轮文档的修正

| 旧判断 | 本轮修正 |
|---|---|
| MCP 仍以 `initialize` 为主 | 2026-07-28 无 initialize，`server/discover` 必实现，每请求 `_meta` |
| OMP 32022 回退符合规范 | 规范要求按 supported 换版本重试，不回退 initialize；OMP 存在偏差 |
| 本仓 OAuth 仅“宿主无 OAuth” | 还存在 safeStorage fail-open、clientInfo 明文、state 可跳过、无 profile |
| 配置解析只需扩路径 | 还需 JSONC/TOML/YAML/数组/简写/deeplink 归一与诊断 |
| ClawHub/skills.sh 可稳定接入 | skills.sh 匿名 401；ClawHub 游标异常；均不宜作主安装源 |
| OMP Skills 安装有回滚 | 无显式回滚；先删旧目录再 rename 有丢失窗口 |
| Agent Plugins 1.0 有标准 contributes | 1.0.0 核心无 contributes；只有 skills/、mcp.json、extensions，客户端私有字段放 extensions |
| `${WORKSPACE_FOLDER}`/`${USER_CONFIG}` 是 Agent Plugins 标准 | 非标准；分别对应本仓/Claude 扩展 |

---

## 10. 下一步建议

1. 先落 MCP 配置夹具与 `McpConfigNormalizer`，再动 host；否则无法稳定验证协议回灌。
2. OAuth 安全 P0 独立修复：fail-closed、clientInfo 加密、state 必校验、profile 化 key。
3. host 回灌按 store→endpoint→link→门面顺序，保留 `McpClientRuntime` 回退开关。
4. Skills 单管线按 OMP 算法级复刻，先补 `rawName/body/frontmatter/realPath` 字段与 46 例碰撞/过滤测试。
5. Skills 安装先修 `execFile`、整目录哈希、固定临时目录、原子替换与 publisher 比较，再谈 registry 接入。
6. Agent Plugins 先实现标准 `plugin.json + skills/ + mcp.json`，扩展字段只放 `extensions["com.yuna.ide"]`。

## 11. 未验证

- OMP `sse-upstream` 完整重连/续传、OAuth 401 重定向链未逐行核对。
- OMP daemon board/租约调度内部未读。
- 2025-06-18 细项仅据 changelog 摘要，未逐页核。
- 本仓 host 是否计划接线、P8-04 daemon 契约未定。
- 真实 AS 联调、厂商 redirect_uri 精确匹配、`iss` 返回未验证。
- electron-store 是否有额外 OS ACL；undici 是否继承系统代理未验证。
- Agent Plugins 1.0 在 Claude Code/Cursor 的官方支持状态未确认；VS Code 已明确支持。
- ClawHub 游标/限流、Smithery 稳定性需多日观测。

## 12. 官方来源

- MCP 2026-07-28：https://modelcontextprotocol.io/specification/2026-07-28
- MCP versioning：https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
- MCP MRTR：https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/mrtr
- MCP authorization：https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization
- MCP security：https://modelcontextprotocol.io/specification/2025-06-18/basic/security_best_practices
- OAuth 2.1：https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/
- RFC 9728：https://www.rfc-editor.org/rfc/rfc9728.html
- RFC 8707：https://www.rfc-editor.org/rfc/rfc8707.html
- RFC 7591：https://www.rfc-editor.org/rfc/rfc7591.html
- RFC 7636：https://www.rfc-editor.org/rfc/rfc7636.html
- RFC 7009：https://www.rfc-editor.org/rfc/rfc7009.html
- Official Registry：https://registry.modelcontextprotocol.io/docs
- Agent Plugins：https://agent-plugins.org/specification
- Agent Plugins schema：https://agent-plugins.org/schemas/1.0.0/plugin.schema.json
- Agent Plugins MCP schema：https://agent-plugins.org/schemas/1.0.0/mcp.schema.json
- Agent Plugins repo：https://github.com/agentplugins/agent-plugins-spec
- VS Code Agent Plugins：https://code.visualstudio.com/docs/agents/reference/agent-plugin-reference
- Claude Plugins：https://code.claude.com/docs/en/plugins-reference
- ClawHub API：https://docs.openclaw.ai/clawhub/http-api
