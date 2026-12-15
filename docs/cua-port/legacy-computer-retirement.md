# 自研「电脑控制」下线方案

- 配套：[README.md](./README.md)（结论与路线）、[capability-matrix.md](./capability-matrix.md)（CUA 能力矩阵）、[host-integration.md](./host-integration.md)（宿主落点）
- 决策：**自研 `computer` 工具整链下线，桌面操作唯一实现 = CUA**（Sir 已定）
- 说明：本文只列「删什么、改什么、怎么保证不漏、怎么验」，不含实现代码

---

## 一、为什么下线，而不是并存或桥接

先纠正一个此前判断里的事实错误：**自研后端在 Windows 上不是「没有实现」**。

| 平台 | 自研后端实际能力 | 证据 |
|---|---|---|
| Windows | 只读面（枚举应用/窗口/显示器、PowerShell 截图、AX 快照）+ 打开应用 + **输入控制（常驻 PowerShell 输入 worker，`SendInput`）** | `computer/backends/windows.ts`、`computer/inputWorkerProcess.ts`、`computer/scripts/inputWorker.ts` |
| macOS | 完整（AX + 截图 + 输入） | `computer/backends/macos.ts`、`macosAx.ts`、`macosCapture.ts`、`macosInput.ts` |
| Linux / Wayland | 完整（含 PipeWire 截图探测） | `computer/backends/linux*.ts`、`wayland*.ts` |

所以下线的理由不是「旧的不堪用」，而是**两套实现同时在线会持续制造四类分裂**：

1. **模型选错工具**：`computer` 与 `cua` 都能点鼠标、都能截图，提示词里必须写「什么场景用哪个」——这条分工永远解释不清，用户看到的是「同一个需求有时好用有时不好用」。
2. **两套授权语义**：自研走 `capabilityGateCore` + 工具策略快照；CUA 走 `cua-app-access` / `cua-system-input` 审批链 + `$DSH_HOME` 持久授权。用户要理解两套「授权」概念。
3. **两套坐标与快照口径**：自研是「显示器统一坐标 + 自研窗口快照」；CUA 是「窗口租约 + 快照版本号（`WINDOW_CHANGED` / `STALE_SNAPSHOT`）」。同一句话在两套里失败表现不同。
4. **两套可视化**：CUA 有 app-cast 预览与动画、会话应用活动；自研没有，也不该再补。

结论：**保留唯一实现（CUA），旧链整体下线**。代价是一次性大改（下表），但换来的是「用户看不出差别的唯一一份桌面能力」。

---

## 二、下线影响清单（实测，按层）

> 以下文件/位置均已在仓库中逐一确认存在。`▣` = 删除，`◐` = 改造，`○` = 保留并说明理由。

### 2.1 工具注册与策略（`src/main/utils/aiRuntime/ide/chat/`）

| 标记 | 位置 | 处理 |
|---|---|---|
| ◐ | `ideChatService.ts`（`set['computer']` 整块，约 `:17622` 起） | 整块移除；`cua` 工具由 `dsh-cua` 行自行注册，宿主不再手写工具 |
| ◐ | `ideChatService.ts:19551` `computerEnabled = coreToolSet.has('computer')` | 改为由 CUA 可用性驱动 |
| ◐ | `ideChatService.ts:19564` `noUiRuntime: !(browserEnabled && computerEnabled)` | **必须改语义**：下线后若原样保留，`computerEnabled` 恒为 `false`，会让所有会话被判为「无 UI 运行时」，静默改变整段提示词行为 |
| ◐ | `ideChatService.ts:225` `cleanupComputerCaptures` / `relocateComputerCaptures` | 截图落盘目录随工具下线；若 CUA 截图需要同类本地化，改为复用（见 2.6） |
| ◐ | `capabilityToolsCore.ts:19,49`（`computerTool`） | 移除该计划位 |
| ◐ | `capabilityGateCore.ts`（computer 两级判定） | 移除 computer 分支，只留 browser |
| ◐ | `capabilityActionSummary.ts:14`（`isReadOnlyComputerRunRequest`） | 移除 |
| ◐ | `toolPermissionRuleEngine.ts`（注释里引用 computer 门） | 同步注释口径 |
| ◐ | `agentApprovalCore.ts:4,45,50`（门面重导出） | 同步导出面 |

### 2.2 工具实现与目录（整目录删除）

| 标记 | 位置 | 说明 |
|---|---|---|
| ▣ | `src/main/utils/aiRuntime/ide/computer/**` | 约 50+ 文件的完整桌面后端（`backends/`、`ax*`、`capture`、`input*`、`localToolRuntime*`、`windowCoverage`、`scripts/`、`__tests__/`） |
| ▣ | `src/main/utils/ai/tools/ide/computerActionPolicy.ts` | 只读动作判定 |
| ▣ | `src/main/utils/ai/tools/ide/worker/computerCapabilityTool.ts` | worker 侧工具壳 |
| ▣ | `src/main/utils/ai/tools/ide/worker/computerDesktopSession.ts` | 会话态 |
| ▣ | `src/main/utils/ai/tools/ide/worker/computerDesktopWorker.ts` | worker |
| ◐ | `src/main/utils/ai/tools/ide/capabilityToolCatalog.ts:153` `COMPUTER_CAPABILITY_DESCRIPTION` | 移除常量 |
| ◐ | `src/main/utils/ai/tools/ide/worker/ideToolWorkerFrames.ts:61` | 移除该工具帧 |
| ◐ | `src/main/utils/ai/tools/ide/worker/ideToolWorkerRuntime.ts:20` | 移除注册 |

### 2.3 提示词与模板变量

| 标记 | 位置 | 处理 |
|---|---|---|
| ◐ | `prompts/` 中 `tool.computer` 条目（含多动作枚举、方法目录） | 整条移除；CUA 的工具描述由 `dsh-cua` 行自带 |
| ◐ | 模板变量 `computerEnabled` | 删除，或改为 `cuaEnabled`（与 `ui-cua.enabled` 同源） |
| ◐ | `computer-safety` 段（随 `computerEnabled` 注入） | 安全段不能直接丢：CUA 侧有等价约束（应用级授权、系统输入默认阻断、子代理禁用），需确认提示词里仍有对应说明 |
| ◐ | `noUiRuntime` 派生 | 见 2.1，必须重算 |

> 提示词面最大的风险不是「删多了」，而是**删完没人发现某段条件提示词永久失效**。验收必须包含「提示词变量为真/为假两种情况下都能正常出文」的对照测试。

### 2.4 设置项与共享类型

| 标记 | 位置 | 处理 |
|---|---|---|
| ◐ | `src/shared/ide/capabilitySettings.ts:29,40,99` | 移除 `computerEnabled`，或保留字段仅作迁移读入后丢弃（见 §四） |
| ◐ | `settings/capabilitySettingsCore.ts:39` | 同上 |
| ◐ | `settings/defaultSettingsCatalogCore.ts:484`（`capabilities.computerEnabled`，默认 `false`） | 删除设置项；**同时确保 UI 不再渲染这个开关** |

### 2.5 渲染层入口

| 标记 | 位置 | 处理 |
|---|---|---|
| ◐ | `components/settings/SettingsCapabilityPanel.tsx:121,211` | 移除「电脑操作」开关；CUA 开关由 `ui-cua` 设置卡提供 |
| ◐ | `components/settings/external/SettingsExternalCallsPanel.tsx:191,335` | 同上（外部调用页里的同款开关） |
| ◐ | `components/panel/useComposerOverlaysController.ts:149` | 移除 `computerEnabled` 透传 |
| ◐ | `hooks/useComposerAtMention.ts:105,284,293` | @ 菜单入口移除 |
| ◐ | `utils/composerAtMention.ts:199,269`（`computer` 提及项） | 移除 |
| ◐ | `components/AppMainWorkspace.tsx:7000` | 移除透传字段 |

### 2.6 可复用资产（不要一起删）

| 标记 | 位置 | 说明 |
|---|---|---|
| ○ | `chat/computerCaptureLocalizer.ts` | 截图本地化/清理/迁移逻辑与 CUA 截图落盘需求同构，**建议改造复用**（改名为通用截图本地化），不要跟着工具一起删 |
| ○ | `nodeServer/server/computer/loudness/**` | 系统音量静音/查询，与桌面操作无关 |
| ○ | `nodeServer/publicRouter/computer/**`（`folderPath` 等） | 文件夹路径能力，被其它功能使用 |
| ○ | `src/renderer/src/apis/computer/systemFolder.ts` | 同上 |
| ○ | `src/renderer/packages/osa/src/components/Computer.tsx` | noVNC 远程桌面视图（移动端远程看屏），**不是** 这个工具 |

> 名字里带 `computer` 的文件有一半不属于本工具。删之前逐个确认调用方，禁止按名字批量删。

### 2.7 测试面（约 15 个文件）

`▣` 直接删：`computerCapabilityTool.test.ts`、`computerDesktopSession*.test.ts`、`computerUse.real.test.ts`、`computerUseE2E.test.ts`、`ideComputerTool.real.test.ts`、`ideComputerToolE2E.test.ts`、`platformReal.test.ts`、`platformBackends.test.ts`、`computerActionPolicy.test.ts`、`ideToolComputerAccept.real.test.ts`、`ToolPolicySnapshot.computerControl.test.ts`。

`◐` 改写：`capabilityToolsCore.test.ts`、`ideCapabilityToolGating.test.ts`、`capabilitySettings*.test.ts`、`composerAtMention.test.ts`、`SettingsCapabilityPanel.test.tsx`、`capabilityPhase7Settings.test.ts`、`promptPortW5b.test.ts`、`toolMediaControlContract.test.ts`、`capabilityToolPrompts.test.ts`、`browserRelayBoot.test.ts`。

---

## 三、下线顺序（关键：先接后断）

不能先删再补——那段时间用户没有任何桌面能力。顺序固定为：

1. **CUA 先在线**（P1 宿主闭环通过）：`cua` 工具可被模型调用、审批链可用、Windows 能力已验证。
2. **开关归一**：把用户可见的「电脑操作」一个开关接到 `ui-cua.enabled`；旧 `capabilities.computerEnabled` 进入只读迁移。
3. **提示词切换**：`computerEnabled` 变量改由 CUA 驱动；`cua` 工具描述进入提示词，`tool.computer` 条目下架。
4. **工具下架**：移除 `set['computer']` 注册与 `computerTool` 计划位（此时模型侧只剩 `cua`）。
5. **代码删除**：删 `ide/computer/**`、worker 侧、策略与动作判定。
6. **测试清理与改写**：按 2.7 执行；每删一处跑一次相关 jest。
7. **全量门禁**：`typecheck` → `lint` → `jest` → `build`，串行执行。

第 1~2 步之间必须有一次**实机对照**：同一台机器上，先让 CUA 完成「读窗口 → 截图 → 点击 → 再读」，确认与旧工具结果一致，再往下走。

---

## 四、存量用户数据与设置迁移

| 数据 | 处理 |
|---|---|
| 设置项 `capabilities.computerEnabled: true` | 迁移为 `ui-cua.enabled = true`（**只升不降**，避免老用户升级后能力凭空消失）；迁移后旧键保留写回但不再读取，标记 `deprecated` |
| 设置项 `capabilities.computerEnabled: false` | 不迁移，保持 CUA 默认（`ui-cua.enabled` 默认关闭） |
| 旧工具产生的截图临时文件 | 首次启动按 `computerCaptureLocalizer` 的清理路径清一次，避免遗留垃圾目录 |
| 旧授权（无持久化，仅会话态） | 无需迁移；CUA 授权是另一套持久化（`$DSH_HOME/storages/cua_permissions_<sha256(profile)>.json`） |
| 会话历史里的 `computer` 工具调用记录 | 只读展示：渲染层必须对「历史消息里出现未知/已下线工具」做兼容（显示为普通工具卡片，不报错、不空白） |

> 最后一条最容易被漏：老会话重新打开时，工具渲染表里已没有 `computer`，如果渲染器按名查组件并直接抛错，用户会看到整段会话白屏。

---

## 五、验收清单

### 5.1 自动化（jest）

- 设置迁移：`computerEnabled=true` → `ui-cua.enabled=true`；`false` 不迁移；重复迁移幂等。
- 提示词：`cuaEnabled` 真/假两态下，核心蓝本与安全段都能正常渲染，不含 `computer` 残留变量。
- 工具集：`buildCoreToolSet` 不再出现 `computer`；`capabilityPlan` 无 `computerTool` 位。
- 历史兼容：含 `computer` 调用的旧会话消息可渲染（快照测试）。
- 保留资产：`folderPath` / `loudness` / `systemFolder` 的用例全绿（证明没有误删）。

### 5.2 实机（`pnpm start:debug:ide`）

| 场景 | 期望 |
|---|---|
| 全新用户，CUA 开关关闭 | 无「电脑操作」开关残留；设置页无空白区块；@ 菜单无桌面入口 |
| 老用户（`computerEnabled=true`）升级 | 设置页只剩 CUA 一个开关且为开启；能力可用 |
| 关闭 CUA 开关后要求模型操作桌面 | 模型明确拒绝并提示需开启能力，不静默失败 |
| 打开老会话（含 `computer` 历史） | 消息正常渲染，工具卡片可读，无白屏 |
| 无头会话要求桌面控制 | 明确拒绝（与旧逻辑等价） |
| 子代理要求桌面控制 | 按 CUA 规则拒绝 |

---

## 六、与其它文档的衔接

- **平台范围**：Windows + macOS 同批（Sir 已定）。macOS 侧的 TCC 引导、签名 `.app` 见 [host-integration.md](./host-integration.md) §3.5。
- **对外 MCP**：`cua-mcp` 在范围内（Sir 已定），随 CUA 主链一起落地，工具名与上游一致。
- **测试口径**：下线的用例不做「保留但跳过」，一律删除或改写——跳过的用例会在后续升级里变成噪声。
