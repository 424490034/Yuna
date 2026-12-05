# 第十一轮 R7-02：插件 / 技能市场 / 自动安装与依赖管理

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-02。
> 上游只读：`D:\code\oh-my-pi`（分析 HEAD `2c974c4c` = tag `19.4.1`；交付目标 `19.4.0`，19.4.1 未发版）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，工作区有其他会话改动，未触碰业务代码）。
> 性质：**只读审计 + 只写本文件**；未改上游/下游业务代码、未提交、未安装、未构建。
> 输入：`66`（§3/§4）、`67`（§4/§6）、`phase11-r5-04`、`phase11-r6-11`（G-02/G-10）、`phase11-03-ext-mcp-skills`、上游 `packages/coding-agent/src/**`、`docs/marketplace.md`、`docs/plugin-manager-installer-plumbing.md`、下游 `src/main/utils/aiRuntime/**`、`src/main/utils/nodeServer/**`。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. **下游插件/技能主体已在第九期落地**：`PluginManagerService`（扫描/安装/升级/启停/热重载/项目域/引用保护/自动更新）、`pluginInstall`（源物化/原子替换/完整性/签名）、`SkillService` + `SkillInstaller`（技能安装/镜像/对账/系统源导入）、市场 UI 与 RPC 均已存在，且部分能力（Ed25519 签名、指纹缓存、安装任务取消）**领先上游**。
2. **已登记项**（不重复搬）：市场插件依赖安装 `--production --ignore-scripts` + doctor 依赖检查（P1，`phase11-03` 卡 05）、插件 scope 消歧（P2）、Skills 全文描述（P2）、skillshare 跨平台 integrity（P2）、插件 digest（D15）。
3. **本轮新发现的可搬运逻辑 10 项**（其中 4 项建议 W1 立即搬）：集中在
   - **技能注册表安装的安全门禁**（脚本审批、解包前完整性、归档路径安全、skills.lock）；
   - **市场自动更新的版本守卫**（未声明版本不得被自动“升级”为 0.0.0）；
   - **市场源分类**（非 `.json` 的 http(s) 应走 git clone，而非当清单下载）；
   - **Windows 大小写冲突守卫**（插件目录名/市场名）；
   - **市场条目内嵌 LSP/DAP 落位**、**克隆超时与废弃克隆清理**、**外部 CLI 配置一次性迁移**。
4. **两条安装链路安全边界差异重大**：上游“模型不可自主从注册表安装插件/技能（CLI/斜杠为用户发起），技能安装对携带脚本的版本强制确认”；下游内置 `skills` MCP 工具 `autoStart=true` 且 `defaultAutoApproveTools:['skills']`，**模型可无确认安装任意市场技能**，且安装路径无脚本审批、无解包前完整性校验——这是本轮最需要收口的 P1 安全边界。
5. **总评**：插件/技能“能不能用”已基本满足；剩余价值集中在**安全门禁、自动更新正确性、跨平台健壮性**。建议 W1 先搬纯逻辑低风险项（C3/C4/C8），同步确认 C1/C2 的产品交互（确认弹窗/是否引入注册表 lock）后进 W2。

---

## 2. 上游插件/技能体系

### 2.1 两套插件管理器

| 管理器 | 职责 | 关键证据 |
|---|---|---|
| `PluginManager` | npm / git / 本地 link 插件：安装、升级、卸载、doctor、features、settings | `packages/coding-agent/src/extensibility/plugins/manager.ts:169`；`cli/plugin-cli.ts:78` |
| `MarketplaceManager` | 市场目录（git/local/url）→ 清单 → 插件缓存 → 注册到 runtime | `extensibility/plugins/marketplace/manager.ts:122`；`cli/plugin-cli.ts:125` |

- 安装目标分类：本地路径 → `link()`；`name@marketplace`（市场已配置）→ 市场；`@scope/pkg`、dist-tag、版本后缀 → npm。证据 `cli/classify-install-target.ts:39-48,92-113`。
- 斜杠命令参数解析：`/marketplace install [--force] [--scope user|project] <name@marketplace>`，证据 `slash-commands/marketplace-install-parser.ts:21-55`；`[--scope] <plugin>` 证据 `:70-99`。

### 2.2 插件清单与依赖安装（npm/git）

- 清单来源：`package.json.omp` → `package.json.pi` → `{version}`；无严格 schema，缺清单仍可安装/列出但运行时跳过。证据 `plugins/manager.ts:660-661`；`docs/plugin-manager-installer-plumbing.md:84-99`。
- 特性括号语法 `pkg[a,b]` / `pkg[*]` / `pkg[]`：`plugins/parser.ts:34-64`。
- 安装流程（关键点）：
  1. 校验包名/git spec（shell 元字符黑名单）：`manager.ts:55-78`；
  2. `bun install --no-cache`（npm 清单缓存刷新）：`:595-603`；
  3. git 重装先 `refreshBunGitCache` 再 `bun update`（避免陈旧 ref）：`:642-648`；`bun-git-cache.ts:49-92`；
  4. 剥除 URL 内联凭据，避免写入 `package.json`/`bun.lock`：`manager.ts:80-98`；`git-url.ts:51-63`；
  5. 安装快照（目录/package.json/bun.lock）+ 失败回滚：`manager.ts:138-146,387-464,717-733`；
  6. 清除陈旧依赖边（防 `DependencyLoop`）：`:563-585`；
  7. 扩展入口安装期校验（可 import 且初始化成功）：`:466-492`。
- 卸载：`bun uninstall` + 显式删 `node_modules/<name>` + 清 runtime state：`manager.ts:797-815`。
- `bun` 调用复用当前可执行文件（`BUN_BE_BUN=1`），不依赖 PATH 上的 bun：`plugins/bun-cli.ts:19-35`。
- 目录链接：Windows 用 junction，避免符号链接权限：`plugins/directory-link.ts:4-6`。
- 运行时状态落盘 `omp-plugins.lock.json`，含 secret 设置，**0600 原子写**：`plugins/runtime-config.ts:22-30`；`docs/marketplace.md:254`。

### 2.3 市场（Marketplace）

- 目录文件优先级 `.omp-plugin/marketplace.json` → `.claude-plugin/marketplace.json`：`marketplace/fetcher.ts:231`。
- 源分类：http(s) 路径以 `.json` 结尾 → 直链清单，否则 → git；`git@`/`ssh://` → git；`owner/repo` → GitHub；本地/绝对路径 → local。证据 `fetcher.ts:72-105`。
- 清单校验：顶层 `name/owner.name/plugins` 必填；**单条非法只跳过该条**；同名（大小写不敏感）去重。证据 `fetcher.ts:124-223`。
- 源解析：相对 `./` 限市场根内、裸名限 `metadata.pluginRoot`、`git-subdir` 子目录越界拒绝、`npm` 源暂不支持。证据 `marketplace/source-resolver.ts:41-215`。
- 缓存：`<cache>/<marketplace>___<plugin>___<version>/`，版本段严格校验防路径穿越；**先在 staging 安装依赖再两次 rename 换入**，失败保留旧副本。证据 `marketplace/cache.ts:24-42,95-137`。
- 依赖安装契约 `DEPENDENCY_INSTALL_ARGS = ["install","--production","--ignore-scripts"]`：`cache.ts:63`；doctor 对缺失依赖 `--fix` 安装：`plugins/manager.ts:1244-1285`。
- 版本解析优先级：目录 `.claude-plugin/plugin.json` → 根 `plugin.json` → 条目 `version` → `package.json` → 源 SHA 前 7 位 → `0.0.0`：`marketplace/manager.ts:608-634`。
- 安装：校验 → 解析源 → 版本/包名/缓存路径冲突检测 → 缓存 → 写注册表（一次写替换旧条目）→ 清理旧缓存 → 迁移重命名运行态；**保留 disabled 状态**。证据 `manager.ts:386-529`。
- 内嵌 LSP/DAP：条目 `lspServers`/`dapAdapters`（内联或包内路径）写入缓存 `.lsp.json`/`.dap.json`，路径逃逸/缺失拒绝。证据 `manager.ts:531-593`。
- 更新：`refreshStaleMarketplaces` 24h 刷新；`checkForUpdates` **只对“目录声明了版本且语义化升级”的条目报告**；`listCatalogVersions` 带 `declared` 标志；`upgradeAllPlugins` 单条失败跳过。证据 `manager.ts:738-767,775-829,922-936`。
- 冲突：缓存路径大小写冲突、runtime 包名冲突（含 npm/link）拒绝。证据 `manager.ts:1016-1084`。
- 清理：删除缓存前汇总用户/各项目 registry 引用，不可读则保留。证据 `manager.ts:1190-1227`。
- 自动更新三档 `off/notify/auto`：`marketplace-auto-update.ts:12-49`。

### 2.4 技能（Skills）

- 发现与注入：`loadSkills` 汇总 provider + 自定义目录 + managed（autolearn），同名冲突按「作者技能 > 已安装包、自定义目录 > provider、先到先得」解析，冲突者命名空间化为 `<ns>/<name>`（再冲突加 `~N`）。证据 `extensibility/skills.ts:157-216,307-621`。
- 命名空间来源优先插件身份 `_source.pluginName`，其次路径；marketplace 缓存路径 `<marketplace>___<plugin>___<version>` 取 plugin 段。证据 `skills.ts:91-110`。
- 插件技能根 `SKILL.md` 单技能化、显式技能路径优先、`${CLAUDE_PLUGIN_ROOT}`/`${OMP_PLUGIN_ROOT}` 替换。证据 `skills.ts:851-860`。
- 陈旧技能重发现（升级换了缓存目录、registry 指向别处）：`rediscoverSkills`/`findStaleSkillStandIn`/`isSkillSuperseded`。证据 `skills.ts:664-781`。
- 注册表安装（skillshare）：
  - 版本解析：精确版本 / dist-tag / 语义化范围（跳过 yanked），yanked/deprecated 告警：`skillshare/installer.ts:62-88`；
  - **下载后先验 SRI，再解包**；tar 拒绝绝对/非规范/重复/非普通条目；保留路径与 `SKILL.md` 必须；staging → rename 原子换入：`installer.ts:93-148`；`tar` 解析见 `installer.ts:115-121`；
  - **携带脚本的版本安装前必须确认**（列出可执行文件与 `scripts/`），非 TTY 拒绝，`--yes` 放行：`installer.ts:193-204,236-240,296-302,616-634`；
  - 三阶段应用（去重已满足 → 下载/校验/解包 → 一次写 manifest+lock 后跨域清理）：`installer.ts:279-334`；
  - manifest `skills.json`（范围/标签）+ lock `skills.lock.json`（version+integrity+resolved），原子写、键排序：`skillshare/manifest.ts:19-51,136-208`；
  - 跨 scope 释放目录清理（global ↔ project）：`installer.ts:155-189`。

### 2.5 外部配置迁移（foreign-config-migration）

- 一次性提示：读取旧 `enabledProviders`/legacy toggle/`CLAUDE_CONFIG_DIR`，按工具列出 `~/` 下 context/skills/commands/prompts/rules/MCP；用 marker 记录已提示。证据 `modes/foreign-config-migration.ts:235-265`。
- 迁移动作：文件 symlink 或 copy 到 agent 目录，MCP server 复制进 `mcp.json`；目标已存在则跳过；完成后写 marker 并刷新技能/命令。证据 `:315-450,483-509`。

### 2.6 Hooks 与插件服务

- Hook 加载：Bun 原生 import，默认导出工厂函数，`pi.on(...)` 注册事件；`sendMessage/appendEntry/registerCommand/registerMessageRenderer/exec`。证据 `extensibility/hooks/loader.ts:75-187`。
- Hook 执行：`tool_call` 可 block；`tool_result` 按字段合并；`context` 链式改写；`before_agent_start` 注入消息；session before_* 可取消。证据 `extensibility/hooks/runner.ts:275-451`。
- Hook API 事件全集（session/agent/turn/compaction/retry/tool/context 等）：`hooks/types.ts:372-485`。
- 插件服务：enable/disable 运行时即时生效但运行中会话保留至重启；`toggle.ts:5-20`；TUI 变更后需 `/reload-plugins`，扩展 tools/hooks 需重启（`docs/marketplace.md:80`）。

---

## 3. 下游现状

### 3.1 插件域（`src/main/utils/aiRuntime/ide/plugins/**`）

| 能力 | 下游实现 | 证据 |
|---|---|---|
| 服务编排/扫描/安装/升级/卸载/启停/热重载 | `PluginManagerService` | `PluginManagerService.ts:336-411,509-539,897-1048,1068-1106,1171-1297` |
| 市场安装管线（源物化/原子替换/元数据合成/完整性/签名/取消阶段） | `pluginInstall` + `pluginInstallReplaceCore` | `pluginInstall.ts:359-429,604-719`；`pluginInstallReplaceCore.ts:42-57` |
| 完整性（目录 SHA-256 + 指纹缓存）与签名（Ed25519/trust gate/requireSignature） | `pluginIntegrityCore` + `pluginSignatureCore` | `pluginIntegrityCore.ts:56-64,138-196`；`pluginSignatureCore.ts:86-246` |
| 升级判定/跨域/预览 | `pluginUpgradeCore` | `pluginUpgradeCore.ts:113-187` |
| 清单/目录校验、目录版本优先级 | `pluginCatalog` + `pluginCatalogVersion` | `pluginCatalog.ts:102-207`；`pluginCatalogVersion.ts:19-24,92-104` |
| 项目域/缓存键/引用保护 | `pluginProjectScopeCore` + `pluginRegistryReferenceCore` | `pluginProjectScopeCore.ts:57-88`；`pluginRegistryReferenceCore.ts:51-65` |
| 市场自动更新（off/notify/auto、24h、单条失败隔离） | `marketplaceAutoUpdate` | `marketplaceAutoUpdate.ts:68-128`；`PluginManagerService.ts:1249-1297` |
| 市场源解析/克隆/直链下载 | `marketplaceSources` + `marketplaceStore` | `marketplaceSources.ts:56-233`；`marketplaceStore.ts:157-293` |
| 内嵌 LSP 加载（`.lsp.json` + 清单 `lspServers`，占位符/路径校验） | `loadPluginLspConfig` | `loadPluginLspConfig.ts:53-61,218-273,306-330` |
| 插件 MCP 贡献 + override 门控 | `pluginRuntimeService` + `mcp.ts` | `pluginRuntimeService.ts:143-158,303-321`；`nodeServer/store/ai/mcp.ts:246-274` |
| 插件 hooks 接入 | `pluginHooksProvider` + `hooksService` | `PluginManagerService.ts:345,72-73` |
| 安装任务（进度/取消/去重） | `pluginInstallJobs` | `PluginManagerService.ts:352-411`；`pluginRpc.ts:292-343` |
| 市场 UI / RPC | `pluginRpc` + `SettingsPluginsPanel`/`MarketPanel` | `pluginRpc.ts:140-547`；`features/yuna/components/settings/**` |

### 3.2 技能域（`src/main/utils/aiRuntime/skills/**`、`ide/skills/**`）

| 能力 | 下游实现 | 证据 |
|---|---|---|
| 技能安装/备份回滚/中断恢复/git 浅克隆 | `SkillInstaller` | `SkillInstaller.ts:76-112,190-217,326-375` |
| 技能业务（clawhub/claude-plugins/skills.sh/zip/directory、镜像、对账、系统源发现导入） | `SkillService` | `SkillService.ts:564-763,874-1016,1134-1155` |
| SRI 完整性核心 + lock 结构（纯逻辑） | `skillIntegrityCore` | `skillIntegrityCore.ts:37-114,117-145` |
| 技能包清单校验/索引 | `skillPackageCore` | `skillPackageCore.ts:48-130` |
| 技能包 zip/目录导入（检查/冲突/覆盖） | `skillPackageImport` | `skillPackageImport.ts:146-259` |
| 模型可用的 `skills` 内置 MCP（search/install/remove/list/init/register） | `builtins/skills` | `builtins/skills/index.ts:79-301`；`builtins/defaults.ts:86-95` |
| 市场搜索/详情 RPC 与 UI | `skillManagerSearch/Detail` + `SkillMarketView` | `skillManagerDetail.ts:91-149`；`features/yuna/components/settings/SkillMarketView.tsx` |

### 3.3 已登记 / 已覆盖（不重复搬）

- 市场插件依赖安装 + doctor 依赖检查（P1）：`phase11-03-ext-mcp-skills.md:271-279`；下游 `pluginInstall.ts` 无 bun install（确认缺口，已登记）。
- 插件 scope 消歧（P2）：`phase11-03:128`；下游 `pluginUpgradeCore.ts:150-152` 已有升级侧，安装/卸载未强制。
- Skills 全文描述（P2）、skillshare 跨平台 integrity（P2）、插件 digest（D15）：`66:46-63`；`67:245-248`。
- 插件目录大小写冲突/引用保护：下游已有 `pluginRegistryReferenceCore`，但仅覆盖卸载引用，未覆盖安装目录名冲突（见 C8）。

---

## 4. 可搬运候选清单（表格）

> 可搬运性：纯逻辑 = 可直接抽纯函数单测；需 UI = 需要确认弹窗/进度；需协议 = 需要新增 nodeServer/RPC 或外部进程。
> 价值：P0 破坏/安全、P1 高价值、P2 次要、P3 记录。
> 波次：W1 立即、W2 确认后、W3 延后/待决。

| 编号 | 能力 | 上游证据 | 下游缺口 | 可搬运性 | 价值 | 工作量 | 风险 | 依赖 | 波次 | 落点文件 | 测试 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **C1** | 技能注册表安装**脚本审批门禁**：携带可执行/`scripts/` 的版本安装前列文件并确认，非 TTY 拒绝 | `skillshare/installer.ts:193-204,236-240,296-302,616-634` | `SkillService.installFromClawhub` 直接 `execSync('clawhub install')`、其余走 git clone，无脚本审阅；`builtins.skills` 自动批准 | 纯逻辑 + 需 UI + 需协议 | **P1** | M | 模型自主安装被加摩擦；需产品定「默认拒绝/仅提示」 | C2 | W1（安全） | 新 `skillScriptApprovalCore.ts`；`SkillService.ts:584-658`；`settingsActionsRpc.ts` | 审批核心单测（decline/cancel/yes）；非 TTY 拒绝 |
| **C2** | 技能注册表安装：**解包前完整性 + 归档路径安全 + 原子 store + skills.lock/范围** | `installer.ts:93-148`（先验 SRI 再解包、保留路径、必须 SKILL.md）；`manifest.ts:19-51,136-208`；`installer.ts:155-189` | 下游仅**拷贝后** SRI（`SkillInstaller.ts:92-95,236-253`）；无 lock/manifest、无跨域清理；远程克隆路径跳过清单校验 | 纯逻辑 + 需协议 | **P1/P2** | M-L | 下游用 git/zip 而非注册表 tarball；需确认是否引入 skills.lock | C1 | W2 | 扩 `skillIntegrityCore.ts`；新 `skillPackageStoreCore.ts`；`SkillService.ts:564-750` | integrity 不匹配拒绝；路径穿越/保留路径拒绝；并发 rename |
| **C3** | 市场自动更新**版本守卫**：仅“目录声明了版本且语义化升级”才升级，未声明版本不自动替换为 0.0.0 | `marketplace/manager.ts:753-767,775-829`；`docs/marketplace.md:229` | `listMarketplaceUpdates` 用 `resolveCatalogVersionForEntry` 回落 0.0.0（`pluginCatalogVersion.ts:103`），`classifyVersionChange` 对非语义化不等即 upgrade（`pluginUpgradeCore.ts:113-122`）→ 标签/未知版本可被“升级”为 0.0.0 | 纯逻辑 | **P2** | S | 低 | 无 | **W1** | `pluginCatalogVersion.ts`（加 `declared`）；`PluginManagerService.ts:1197-1242` | 未声明版本不升级；同标签不升级 |
| **C4** | 市场源分类：非 `.json` 的 http(s) 应走 git clone，而非当清单下载 | `marketplace/fetcher.ts:72-105,276-306` | `marketplaceSources.parseMarketplaceInput` 对任意非 `.git`/非 GitHub 的 http(s) 返回 `url`（`marketplaceSources.ts:86-105`），`materialize` 当 JSON 下载（`:204-233`）→ GitLab 等仓库 URL 失败 | 纯逻辑 | **P2** | S | 低 | 无 | **W1** | `marketplaceSources.ts:86-105` | GitLab https → git；`.json` → url |
| **C5** | 市场条目**内嵌 LSP/DAP 配置**落位（内联 map 或包内路径 → `.lsp.json`/`.dap.json`，路径逃逸拒绝） | `marketplace/manager.ts:531-593` | 下游 `loadPluginLspConfig` 只读插件自身 `.lsp.json`/清单 `lspServers`（`loadPluginLspConfig.ts:218-273`），市场目录条目的 `lspServers`/`dapAdapters` 未解析、未落位（`pluginInstall.ts:78-95` 条目类型无此字段） | 纯逻辑 | P2 | M | 路径逃逸；DAP 下游无运行时需先确认 | 无 | W2 | `pluginInstall.ts`；`pluginCatalog.ts` | 内联写 `.lsp.json`；越界/缺文件拒绝 |
| **C6** | 市场克隆**超时 + 废弃临时克隆清理** | `marketplace/fetcher.ts:21,24-36,317-331`（30min 超时、启动清理 `.tmp-clone-*`） | `marketplaceSources.cloneRepo` 无超时（`:160-178`）；临时目录在 `os.tmpdir`，崩溃泄漏 | 纯逻辑 | P3 | S | 低 | 无 | W3 | `marketplaceSources.ts` | 超时中止；陈旧临时目录清理 |
| **C7** | **外部 CLI 配置一次性迁移**（context/skills/commands/prompts/rules/MCP + marker，symlink/copy） | `modes/foreign-config-migration.ts:235-265,315-450,483-509` | 下游仅技能系统源发现/导入（`SkillService.ts:874-1016`），无 context/commands/prompts/rules/MCP 迁移，无 marker | 需 UI + 需协议 | P2/P3 | M | 与文档 57「广覆盖」方向重叠，可能重复/冲突 | 产品决策 | W3 | 新 `foreignConfigMigrationService.ts` + UI | opt-in 门禁；marker 幂等；目标已存在跳过 |
| **C8** | 插件安装目录名**大小写冲突守卫**（Windows） | `marketplace/manager.ts:1016-1084`；`registry.ts:168-180` | 目标目录 `path.join(root, sanitizeSlug(pluginName))`（`pluginInstall.ts:505-512`），`sanitizeSlug` 保留大小写（`:172-178`），Windows 下 `Foo`/`foo` 同目录静默覆盖，无冲突检查 | 纯逻辑 | **P2** | S | 低（仅 Windows 生效） | 无 | **W1** | `pluginInstall.ts`（安装前查同根目录大小写等价） | 大小写等价目录拒绝 |
| **C9** | 市场名**大小写冲突守卫**（Windows 缓存目录） | `marketplace/manager.ts:139-157`；`registry.ts:168-180` | `marketplaceStore` 以 name 为对象键（区分大小写），`finalMarketplaceLocation` 用 `sanitizeSlug(name)`（`marketplaceStore.ts:107-116,157-201`），Windows 下同名异 case 会写同一缓存目录 | 纯逻辑 | P3 | S | 低 | 无 | W3 | `marketplaceStore.ts` | 大小写等价市场名拒绝 |
| **C10** | 技能安装**清单/入口校验覆盖所有来源**（远程克隆后也校验） | `skillshare/installer.ts:102-148`（必须 `SKILL.md`）；`skillPackageCore.ts`（下游已有校验但未覆盖远程路径） | `registerSkillFromDir` 只解析 frontmatter（`SkillService.ts:710-750`），未调用 `validateSkillManifest`；`assertManifest` 仅 `installer.install`（zip/directory）触发（`SkillInstaller.ts:51-79`） | 纯逻辑 | P2 | S | 低 | C2 | W2 | `SkillService.ts:710-750` | 非法名/入口拒绝；远程克隆同样校验 |

> 说明：`pluginInstall` 的完整性/签名/原子替换/取消阶段、`pluginUpgradeCore` 的跨域预览、`pluginCatalog` 的逐条拒绝与大小写去重、`pluginRegistryReferenceCore` 的卸载引用保护均已具备，不列入候选。
> 未确认项单列于 §8：插件 secret 设置落盘权限、`sanitizeSlug` 对多插件同 slug 的通用冲突、DAP 下游是否有运行时。

---

## 5. 依赖 / 签名 / 回滚 / 热加载专项

### 5.1 依赖安装

- **上游**：市场插件缓存时在 staging 执行 `bun install --production --ignore-scripts`，失败保留旧副本；doctor 对缺失依赖 `--fix`。证据 `marketplace/cache.ts:63,77-83,95-137`；`plugins/manager.ts:1244-1285`。
- **下游**：`pluginInstall.ts` 无任何 `bun install`/依赖检查（确认缺口）。此项**已登记 P1**（`phase11-03:271-279`），本报告不重复登记，仅作为 C1/C2 的依赖前置：技能脚本审批与插件依赖安装共享「外部进程执行 + 超时/取消/审计」基建。
- **建议**：依赖安装与脚本审批统一走一个受控子进程封装（超时、取消、stderr 审计、`--ignore-scripts` 默认），避免两处各写一套。

### 5.2 版本与签名

- **上游**：插件无 Ed25519 签名，仅有 skillshare tarball SRI（sha512）；市场版本按清单/条目/SHA 回退。证据 `skillshare/installer.ts:93-95`；`marketplace/manager.ts:608-634`。
- **下游**：已有 Ed25519 签名（`plugin.sig`，keyId/trust/requireSignature）与目录 SHA-256 摘要、指纹缓存。证据 `pluginSignatureCore.ts:86-246`；`pluginIntegrityCore.ts:56-64,138-196`。
- **结论**：签名面下游领先，无需搬；但**技能注册表安装**仅有下游自研 SRI（拷贝后校验），缺“解包前校验 + lock 固定”（C2）。跨平台一致性（gzip OS 字节）已登记 P2。

### 5.3 回滚

- **上游**：npm/git 安装快照目录 + `package.json` + `bun.lock`，任一阶段失败全部还原；doctor 版本漂移单包重装。证据 `plugins/manager.ts:138-146,429-464,717-733,1299-1332`。
- **下游**：插件走 staging + 两次 rename 原子替换，校验失败只丢新副本（`marketplaceReplace` / `pluginInstallReplaceCore.ts:42-57`；`pluginInstall.ts:668-715`）；技能走 `.bak` 备份 + 拷贝后 SRI + 启动恢复 `.bak`/`.cleanup`（`SkillInstaller.ts:76-112,326-375`）。
- **缺口**：技能注册表安装缺 lockfile，故“回滚到上一已锁定版本”只能靠 `.bak`（进程崩溃可恢复，但无版本级回滚语义）；C2 的 lock 可补齐。

### 5.4 热加载

- **上游**：插件 enable/disable 对运行中会话延迟到重启；TUI 市场变更需 `/reload-plugins`，扩展 tools/hooks 需重启。证据 `docs/marketplace.md:80`；`toggle.ts:5-20`。
- **下游**：`reloadPluginRuntime` 无需重启进程重读贡献（`PluginManagerService.ts:825-844`）；安装/启停后 `broadcastPluginsChanged` + LSP 后台 reload（`pluginRpc.ts:84-90`）；插件 MCP 由 `pluginRuntimeService` 缓存键（discoveryVersion+workspace+root+overrides）失效（`pluginRuntimeService.ts:128-158`）。
- **结论**：热加载下游更完整，无需搬；但需保证 C3/C8 的变更同样触发 `bumpPluginDiscoveryVersion` 与缓存失效。

---

## 6. 自主 vs 审批链路

### 6.1 上游

- **模型不能自主从注册表安装插件/技能**：插件安装是 `omp plugin` / `/marketplace`，技能安装是 `omp skill install` / `/skills`，均为用户发起（CLI/斜杠）。证据 `cli/plugin-cli.ts:410-561`；`cli/skill-cli.ts:429-449`。
- 技能安装对**携带脚本的版本强制确认**（非 TTY 拒绝，`--yes` 放行）。证据 `skillshare/installer.ts:296-302,616-634`。
- 模型可创建/编辑 **managed（auto-learn）技能**，但不从市场拉取；managed 技能解析 dead-last，且写入前检查作者技能占名。证据 `skills.ts:247-251,544-603`。

### 6.2 下游

- **模型可自主安装市场技能**：内置 `builtin.skills` MCP `autoStart=true`、`defaultAutoApproveTools:['skills']`（`builtins/defaults.ts:86-95`），`skills` 工具的 `install` action 直接调用 `SkillService.install`（`builtins/skills/index.ts:200-219`）。
- 安装路径：`clawhub` 走 `execSync('clawhub install')`（无审批、无完整性），其余走 `git clone` 后直接注册（无清单强校验、无脚本审阅）。证据 `SkillService.ts:584-658`。
- **插件安装仅经渲染层 RPC**（用户点击），模型无插件安装工具；未信任签名需 `trust=true` 由 UI 传入。证据 `pluginRpc.ts:240-289`；`pluginInstall.ts:604-632`。

### 6.3 安全边界建议（差异与收口）

| 维度 | 上游 | 下游 | 建议 |
|---|---|---|---|
| 发起者 | 用户 CLI/斜杠 | 模型可自主（技能） | 模型自主安装保留，但加“脚本/可执行审阅 + 完整性校验” |
| 脚本执行 | 强制确认，非 TTY 拒绝 | 无审阅 | 搬 C1；默认拒绝携带脚本的自主安装，人工确认放行 |
| 完整性 | 解包前 SRI + lock | 拷贝后 SRI，无 lock | 搬 C2；至少在克隆后、注册前做一次内容 SRI 与清单校验（C10） |
| 不可信来源 | — | 技能无来源信任分级；插件有 Ed25519 trust gate | 技能市场增加“来源白名单/首次确认”，与插件 trust 对齐 |
| 可审计 | 脚本文件列表 + 失败原因 | 仅日志 | 安装结果回传脚本清单/摘要/来源，落审计 |

> 结论：下游“自主安装”能力本身不是问题，问题是**缺少脚本审阅与解包前完整性**。C1+C2+C10 合起来即可把两条链路的安全边界对齐到“用户发起默认放行、模型发起默认收紧”。

---

## 7. 排序建议

1. **W1（立即，纯逻辑/低风险）**
   - C3 市场自动更新版本守卫（S）——防止自动更新把标签/未知版本降级为 0.0.0。
   - C4 市场源分类修正（S）——修复 GitLab 等 http(s) 仓库 URL 无法添加。
   - C8 插件目录大小写冲突守卫（S）——Windows 静默覆盖风险。
   - C1 技能脚本审批门禁（M，安全）——与 C2 解耦，先做“安装前确认”，可独立上线。
2. **W2（确认后）**
   - C2 技能注册表安装完整性/lock/跨域清理（M-L）——需产品确认是否引入 `skills.json`/`skills.lock.json` 与注册表 tarball 模式。
   - C10 技能清单校验覆盖远程克隆（S）——依赖 C2 的 store 抽象。
   - C5 市场条目内嵌 LSP/DAP 落位（M）——需确认下游 DAP 是否有运行时。
3. **W3（延后/待决）**
   - C6 克隆超时与废弃克隆清理（S）。
   - C7 外部 CLI 配置一次性迁移（M）——与文档 57 方向重叠，需产品决策。
   - C9 市场名大小写冲突守卫（S）。

**合并注意**：C1/C2/C10 同触 `SkillService.ts`/`SkillInstaller.ts`，建议同一 PR 或串行；C3/C4/C8 各自独立小 PR，互不冲突。

---

## 8. 风险与待决

### 8.1 待决（未确认，需产品/实测）

1. **技能是否引入注册表 tarball + lock**：下游当前是“git clone / clawhub CLI / zip”，C2 的 lock 语义需先决定是否迁移到注册表分发；若不迁移，C2 可裁剪为“解包前 SRI + 归档安全 + 清单校验”。
2. **模型自主安装的默认策略**：C1 的确认门禁默认“拒绝”还是“提示并放行”？影响自主性；建议默认拒绝携带脚本的版本，纯文档技能放行。
3. **下游 DAP 运行时**：C5 的 `dapAdapters` 落位是否有消费方，未确认；若下游不跑 DAP，可只做 `lspServers`。
4. **插件 secret 设置落盘权限**：上游 runtime lock 0600（`runtime-config.ts:22-30`）；下游插件设置经 `settingsRegistryCore`（`pluginSettingsRegistration.ts:36-56`）落到何处、是否 0600 未确认（可能由 electron-store 默认权限承载）。
5. **`sanitizeSlug` 多插件同 slug**：两个不同插件名清洗后同 slug（如 `a/b` 与 `a_b`）会写同一目录，除大小写外还有此通用冲突，未确认是否有守卫。

### 8.2 风险

1. **安全回归**：C1/C2 收紧后，模型自主安装可能失败率上升；需提供清晰错误与人工放行入口。
2. **自动更新误升级**：C3 若只加 `declared` 而未统一“非语义化标签不升级”，仍可能误判；需同时约束 `classifyVersionChange` 的调用点。
3. **市场源分类回归**：C4 改动 `parseMarketplaceInput` 会影响“本地 file/json/url/github/git”全部路径，需全量单测覆盖（已有 `marketplaceSources.test.ts`）。
4. **Windows 专属**：C8/C9 仅在大小写不敏感文件系统触发，CI 需补 Windows 用例或注入平台参数。
5. **与已登记 P1 依赖安装的耦合**：C1 的脚本审批与市场插件依赖安装都需要受控子进程封装，建议同批设计，避免两套。

---

## 9. 结论

1. 下游插件/技能体系**已相当完整**：安装、升级、卸载、项目域、签名、完整性、热重载、市场 UI/IPC 均已具备，且签名与指纹缓存领先上游。
2. 本轮真正值得搬的不是“主链路”，而是**安全门禁与正确性细节**：C1（脚本审批）、C2（解包前完整性+lock）、C3（自动更新版本守卫）、C4（市场源分类）、C8（Windows 大小写冲突）为最高性价比。
3. **最紧要的安全边界**：下游内置 `skills` MCP 默认自动批准，模型可无确认安装任意市场技能且无脚本审阅——建议 W1 先落 C1，W2 落 C2+C10。
4. 其余（C5/C6/C7/C9）按产品与平台优先级延后；已登记的 P1 市场依赖安装仍按原计划执行，并与 C1/C2 共用受控子进程基建。
5. 本报告未运行任何构建/测试；C1/C2/C3/C4/C8 的实现前需按仓库规范补 Jest 用例（纯逻辑核心优先），并在明暗主题下实机核对市场/技能面板无空白或重复。

---

*证据边界：本文件仅基于上游 `2c974c4c` 与下游 `vite` 工作区的只读源码、`git ls-files`/`Select-String` 与既有 66/67/phase11 证据；未运行 build/test/install，未修改业务代码、上游仓库或其他文档。*
