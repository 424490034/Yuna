# F41-Edge AI引擎替换为AutoPilot — 完成进度

## 一、子任务信息

- **子任务名**：F41-Edge AI引擎替换为AutoPilot
- **迭代**：ai-runtime-refactor
- **优先级**：P1
- **预估工时**：约 2 周（含 AutoPilot 源码 fork + RPC 层自研）
- **开始日期**：2026-06-20（设计启动）
- **预计完成**：2026-07-27（待评审门控后确认）
- **当前阶段**：设计文档 v2.0 修订完成，待用户评审门控通过后启动开发
- **技术选型**：混合迁移方案 — 保留 edgePageAgent 自研循环 + 移植 AutoPilot v2 DOM 操作层（RPC IIFE 注入）

> **核心诉求**：当前 Edge 版本的 AI 仅能进行页面信息获取（只读），无法操作页面。F41 的目标是让 AI 真正具备 Playwright 级页面操作能力（16 种 DOM 动作）。

## 二、设计文档修订进度（v2.0 架构偏差修正）

| 文档 | 版本 | 状态 | 说明 |
|------|------|------|------|
| 架构设计文档 | v2.0 | ✅ 完成 | 基于 AutoPilot v2 实际源码重写，修正 6 处架构偏差 |
| 接口设计文档 | v2.0 | ✅ 完成 | 对齐 v2.0 架构，RPC 接口 + 错误码 + 兼容性 |
| 产品需求文档 | v2.0 | ✅ 完成 | AC-1/AC-2/AC-2a 对齐混合方案，US-04 断言标注可选 |
| 测试用例文档 | v2.0 | ✅ 完成 | 全局对象/工具名/循环协议/stopReason 全面对齐 v2.0 |
| 页面与动效设计文档 | v2.0 | ✅ 完成 | 修复高亮矛盾 + StopReason 体系改为 edgePageAgent 语义 |
| 完成进度文档 | v1.0 | ✅ 本次产出 | 任务拆分 + 里程碑 + 技术债影响分析 |

## 三、任务拆分

### 阶段一：AutoPilot 源码 RPC 层（M1）— 在 `d:\code\AutoPilot-master` fork

| 任务ID | 任务 | 状态 | 说明 |
|--------|------|------|------|
| F41-T01 | Fork AutoPilot 源码到独立远端 | 📋 待开始 | 架构文档 10.2，需 push 到独立远端 |
| F41-T02 | 新增 `src-v2/web/rpc/index.ts` | 📋 待开始 | RPC 暴露层 ~120 行，挂载 window.__ap_rpc__（7 个方法） |
| F41-T03 | 新增 `src-v2/web/rpc/action-dispatch.ts` | 📋 待开始 | action → helpers 调用映射 ~80 行，复用 dom-tool 底层 |
| F41-T04 | 新增 `src-v2/web/rpc-iife-entry.ts` | 📋 待开始 | IIFE 构建入口，自动调用 createAutoPilotRpc() |
| F41-T05 | `tsdown.config.ts` 新增 IIFE 构建目标 | 📋 待开始 | format:iife / name:AutoPilotRpc / 依赖全内联 |
| F41-T06 | 构建并验证 `autopilot-v2-web-rpc.js` | 📋 待开始 | 产物 < 100KB gzip，window.__ap_rpc__ 就绪 |

### 阶段二：主进程桥接层（M2）— yuan-platform

| 任务ID | 任务 | 状态 | 说明 |
|--------|------|------|------|
| F41-T07 | 安装 agentpage npm 包 | 📋 待开始 | 仅用 core 纯函数，禁用 engine/web 层 |
| F41-T08 | 新增 `autoPilotBridge.ts` | 📋 待开始 | ~250 行，injectIIFE/generateSnapshot/executeTool/executeNavigate/refreshAgent/highlightElement |
| F41-T09 | 新增 `autopilotHelpers.ts` | 📋 待开始 | ~80 行，detectSnapshotChange/isIneffectiveClick 封装 |
| F41-T10 | core 纯函数 import 验证 | 📋 待开始 | computeSnapshotFingerprint/computeSnapshotDiff 主进程可用 |
| F41-T11 | 构建产物复制到 `resources/` | 📋 待开始 | autopilot-v2-web-rpc.js 随仓库版本管理 |

### 阶段三：edgePageAgent 接入（M3）

| 任务ID | 任务 | 状态 | 说明 |
|--------|------|------|------|
| F41-T12 | `edgePageAgent.ts` TOOL_DISPATCH 改桥接 | 📋 待开始 | PageControllerBridge.* → AutoPilotBridge.* |
| F41-T13 | observeAll 多 Tab 感知调整 | 📋 待开始 | 当前 Tab generateSnapshot 完整快照 + 后台 Tab getPageInfo 只读摘要 |
| F41-T14 | 快照变化检测集成 | 📋 待开始 | fingerprint 比较 + 无效点击提示注入 |
| F41-T15 | 元素高亮集成 | 📋 待开始 | executeTool 内部 highlightElement（绿色普通/红色危险） |
| F41-T16 | F36 工具审批集成 | 📋 待开始 | 危险动作（click/press/upload_file）ask 模式拦截 |
| F41-T17 | `edgeTools.ts` 工具注册对齐 | 📋 待开始 | action 名对齐接口 1.3 枚举 |
| F41-T18 | `edgePrompt.ts` 系统提示词更新 | 📋 待开始 | 工具描述对齐新 action 名 + hashID 选择器说明 |
| F41-T19 | `edgeIpcBridge.ts` 高亮方法委托 | 📋 待开始 | 高亮相关方法委托给 AutoPilotBridge |

### 阶段四：移除旧代码（M4）

| 任务ID | 任务 | 状态 | 说明 |
|--------|------|------|------|
| F41-T20 | 移除 `PageControllerBridge.ts` | 📋 待开始 | ~480 行，被 AutoPilotBridge 替代 |
| F41-T21 | 移除冗余 pageActionTools 文件 | 📋 待开始 | click/type/scroll/select/hover/press/getElementDetail/readContent/wait 工具（保留 screenshot/tab/agentStep/sessionContext/schemas/errors） |
| F41-T22 | 移除 `elementContextFormatter.ts` | 📋 待开始 | ~100 行，AutoPilot 快照自带元素标注 |
| F41-T23 | 移除 `renderer/pageOperatorScripts/` | 📋 待开始 | ~500 行渲染层注入脚本 |
| F41-T24 | 移除 `resources/page-controller-iife.js` | 📋 待开始 | ~3000 行 page-agent IIFE |

### 阶段五：联调与验收（M5）

| 任务ID | 任务 | 状态 | 说明 |
|--------|------|------|------|
| F41-T25 | lint + typecheck 通过 | 📋 待开始 | 仅修改文件 |
| F41-T26 | 功能测试 | 📋 待开始 | TC-01~TC-11（测试用例文档） |
| F41-T27 | 集成测试 | 📋 待开始 | IT-01 完整任务 / IT-02 Tab 切换 / IT-03 流式广播 |
| F41-T28 | 性能与回归测试 | 📋 待开始 | PT-01 性能 + RT-01 回归（F8/F9/F36/F38 不受影响） |
| F41-T29 | 验收 + 文档更新 | 📋 待开始 | 设计文档偏差同步 + 验收签字 |

## 四、技术债影响分析

### 技术债影响分析 — 2026-07-06

- **已扫描技术债**：参考 F38 完成进度 2026-06-22 扫描结论（同迭代共 18 项：L2:7 / L3:8 / F24:3），并复核 F1/F2 技术债文档（均为空，无登记记录）
- **影响本期开发的**：无
  - L2（多渠道适配器）：外部渠道接入，与 edge 页面操作无交集
  - L3（APIGateway 多方言）：REST API 网关，与 edge 页面操作无交集
  - F24（渲染管线与写侧 Context）：F41 移除的是 edge 渲染层注入脚本（pageOperatorScripts），不影响消息渲染管线本身
  - F1（模型配置迁移）/ F2（AiRuntimeCore）：技术债为空
- **无影响的技术债**：18（已确认不涉及本子系统）
- **结论**：可启动（评审门控通过后）

> **备注**：F41 不引入 executeAgentLoop，保留 edgePageAgent 自研循环与 Vercel AI SDK + provider compat 体系，因此不触及模型配置（F1）与 AI Runtime Core（F2）的现有技术债。

## 五、依赖关系

```
M1（AutoPilot RPC 层）：
  T01（Fork）→ T02/T03（rpc 模块）→ T04（IIFE 入口）→ T05（构建配置）→ T06（产物验证）

M2（主进程桥接层）：
  T07（agentpage 包）→ T08（Bridge）/ T09（Helpers）/ T10（纯函数验证）
  T06（M1 产物）→ T11（复制到 resources）

M3（edgePageAgent 接入）：
  T08 + T11 → T12（TOOL_DISPATCH 改造）
  T12 → T13（observeAll）/ T14（变化检测）/ T15（高亮）/ T16（审批）
  T12 → T17（edgeTools）/ T18（edgePrompt）/ T19（edgeIpcBridge）

M4（移除旧代码）：
  T12 完成后 → T20~T24（移除清单，可并行）

M5（联调验收）：
  M3 + M4 完成 → T25~T29
```

## 六、里程碑

| 里程碑 | 目标日期 | 状态 | 技术验证 |
|--------|----------|------|----------|
| M1-AutoPilot RPC 层 | 2026-07-06 | ✅ 完成 | IIFE 产物 39.8KB/gzip 13KB + window.__ap_rpc__ 8 方法就绪 |
| M2-主进程桥接层 | 2026-07-06 | ✅ 完成 | autoPilotBridge.ts(370行) + autopilotHelpers.ts + typecheck 0 错误 |
| M3-edgePageAgent 接入 | 2026-07-06 | ✅ 完成 | 体系切换全链路 + fingerprint + 高亮，typecheck 0 错误 |
| M4-移除旧代码 | 2026-07-06 | ✅ 部分完成 | 9 旧工具移除 + edgeIpcBridge 改造；PageControllerBridge 完整移除待 F39 |
| M5-联调与验收 | 2026-07-06 | 🔄 静态完成 | lint + typecheck F41 相关 0 错误；运行验证延后 |

## 七、阻塞项

- **AutoPilot 源码 Fork**（T01）：需用户确认 Fork 远端地址与维护策略后才能启动 M1
- **评审门控**：设计文档 v2.0 需用户确认通过后方可进入开发

## 八、变更记录

- 2026-06-20：F41 子任务启动，产出 v1.0 设计文档（产品/架构/接口/页面/测试）
- 2026-07-06：**可行性验证发现 v1.0 设计与 AutoPilot v2 实际源码存在 6 处重大架构偏差**（全局对象名、executeTool RPC、AIClient 接口、executeAgentLoop 运行位置、多 Tab 能力、F39 依赖）
- 2026-07-06：用户决策 — 暂停开发，采用「保留现有循环 + 移植 AutoPilot DOM 操作层」混合方案，先修订设计文档
- 2026-07-06：架构设计文档 v2.0 完成（修正 6 处偏差，确立混合方案）
- 2026-07-06：接口设计文档 v2.0 完成（RPC 接口 + 错误码 + v1.0 兼容性）
- 2026-07-06：产品需求文档 v2.0 完成（AC-1/AC-2/AC-2a 对齐混合方案，F38 改为保留，US-04 断言标注可选）
- 2026-07-06：测试用例文档 v2.0 完成（全局对象/工具名/循环协议/stopReason 全面对齐）
- 2026-07-06：页面与动效设计文档 v2.0 完成（修复高亮矛盾 + StopReason 改为 edgePageAgent 语义）
- 2026-07-06：完成进度文档产出（5 阶段 / 29 任务 / 5 里程碑 + 技术债影响分析），待用户评审门控通过后启动开发
- 2026-07-06：**M1（AutoPilot RPC 层）完成** ✅
  - **方案变更**：用户决策采用「复制源码到主仓库自维护」（替代原 Fork AutoPilot + agentpage npm 包方案）
  - **复制清单**：AutoPilot src-v2 的 `core/shared`（helpers.ts / snapshot/engine.ts / event-listener-tracker.ts / constants.ts + 精简 types.ts 仅 TaskItem + 精简 tool-registry.ts stub 剔除 typebox）+ `web`（ref-store.ts / helpers/base / helpers/actions）→ `src/main/utils/aiRuntime/agents/edge/autopilot-src/`
  - **自写**：`web/rpc/action-dispatch.ts`（复刻 dom-tool 14 种 action，剔除 typebox/ToolDefinition）+ `web/rpc/index.ts`（window.__ap_rpc__ 8 方法）+ `web/rpc-iife-entry.ts`
  - **构建**：`scripts/bundle-autopilot-iife.mjs`（esbuild IIFE），产物 `resources/autopilot-v2-web-rpc.js` = 39.8KB / gzip 13.0KB（远低于 100KB 目标）
  - **验收**：构建成功（21ms）+ 体积达标 + 8 个 RPC 方法（generateSnapshot/executeDomAction/getPageInfo/resetRefStore/getRefStoreInfo/getElementByRef/waitForSelector/destroy）全部就绪
  - **设计文档偏差**（待 M2 后同步修订）：架构文档第四章/接口文档假设「AutoPilot 仓库新增 rpc/ + agentpage npm import」，实际为「yuan-platform 内复制源码自维护」。functionally equivalent，文档需对齐集成方式描述
- 2026-07-06：**M2（主进程桥接层）完成** ✅
  - **autoPilotBridge.ts**（~370 行）：class AutoPilotBridge 单例，方法接受 `webContentsId:number`（对齐 edgePageAgent 现状调用风格 `wc.id`）；实现 injectIIFE（含存活校验+导航重注入+waitForRpcReady）/ generateSnapshot / executeTool（含 withTimeout 超时控制）/ executeNavigate（goto→loadURL，back/forward 双兼容 navigationHistory+goBack）/ refreshAgent（resetRefStore）/ highlightElement / clearHighlights / destroy；导出 `isDangerousAction` + 单例 `autoPilotBridge`
  - **autopilotHelpers.ts**：detectSnapshotChange（fingerprint 比对 + 变化时算 diff）+ isIneffectiveClick，import autopilot-src/core/shared/helpers 纯函数
  - **验收**：`pnpm run typecheck` 全项目仅 2 个 pre-existing 错误（EdgeWebView/index.tsx + skill-transform.ts，均与 F41 无关），autopilot-src + autoPilotBridge + autopilotHelpers **0 类型错误**，证明复制源码 + stub 方案类型自洽
- 2026-07-06：**M3 核心（edgePageAgent 接入 + elementIndex→selector 体系切换）完成** ✅
  - **autopilotDomTools.ts**（~260 行）：9 个 DOM 工具（click/input/scroll/select/hover/press/get_element_detail/read_content/wait），name 保持 page_ 前缀（mapActionToTool 零改动），参数 selector 体系，execute 调 autoPilotBridge.executeTool；导出共享 getActiveWebContents + runDomAction
  - **edgePageTools.ts** 重写：移除 9 个 elementIndex 工具 import，聚合 autopilotDomTools（保留 screenshot/tab/agentStep/executeJS）
  - **agentStepTool.ts** 重写：dispatchAction 改为调 runDomAction + autoPilotBridge.generateSnapshot（移除 9 旧工具依赖），ACTION_PRIMITIVE_PARAM_MAP elementIndex→selector
  - **pageActionSchemas.ts**：agentStepSchema 全面切换 elementIndex→selector
  - **edgePageAgent.observeAll**：PageControllerBridge.getBrowserState → 当前 tab autoPilotBridge.generateSnapshot（含 #hashID）+ 后台 tab getPageInfo 轻量摘要；注入点 injectPageController→injectIIFE
  - **system_prompt.md**：<browser_state> 从 [index]<type> 改为 [tag] "text" #hashID 格式；<browser_rules> 教 AI 用 selector（#hashID）定位
  - **验收**：typecheck F41 相关 **0 错误**（全项目仅 2 个 pre-existing），体系切换全链路打通
  - **剩余**：M3-4（fingerprint 变化检测 + 高亮集成）+ M4（移除 9 旧工具文件 + PageControllerBridge + pageOperatorScripts + page-controller-iife.js）+ M5（联调验收）
- 2026-07-06：**M3-4（增强）+ M4（部分）+ M5（静态验收）完成** ✅
  - **M3-4 fingerprint 变化检测**：edgePageAgent OBSERVE 阶段集成 detectSnapshotChange（autopilotHelpers），上轮交互动作后快照指纹不变则注入「元素可能无效，请换目标」提示
  - **M3-4 元素高亮**：autoPilotBridge.executeTool 内部集成 highlightElement（操作前；普通绿色 300ms 自动清除 / 危险操作红色持续到完成）+ clearHighlights（危险操作后/异常时）
  - **M3-4 F36 审批**：通过工具 forceApproval 隐式集成（autopilotDomTools 的 click/press 标 forceApproval，edgePageAgent 现有审批机制处理）
  - **M4 部分完成**：移除 9 个 elementIndex 旧工具文件；edgeIpcBridge 改造（removeInjectedPageController → autoPilotBridge.removeInjected）；PageControllerBridge/elementContextFormatter/pageOperatorScripts 保留（依赖未清，PageControllerBridge 完整移除需 F39 改造 pageExecuteJavaScriptTool）
  - **M5 静态验收**：lint + typecheck F41 相关 **0 错误**；顺手修复 edgePageAgent 2 个 pre-existing lint 错误（L583 escape + L592 any→SDK 类型 NonNullable<Parameters<typeof streamText>[0]['providerOptions']>）
  - **运行验证**：按 [[feedback_defer_runtime_validation]] 延后到所有开发完成后统一进行
  - **F41 核心开发完成**，待用户确认后进入 F39

## 九、设计评审记录

### 评审门控 — 2026-07-06

- **评审结果**：🟡 用户选择「继续修改设计」，暂不进入开发（等待具体修改指示）
- **已确认产品决策**：
  - ✅ **F38 子智能体（spawn_subagent）保留** — 对齐架构 7.4 保留清单与 F38 设计 T14（注入 edge agent）。v2.0 保留 edgePageAgent 循环，F38 注入不受 DOM 操作层替换影响
  - ✅ **webSearchTool / webFetchTool 暂不暴露** — Edge AI 工具集保持精简，对齐接口设计文档第三章工具列表。后续如需单独补充
- **待用户指明**：用户未指明具体需修改的文档/章节，等待进一步指示后修订并重新走门控
- **待开发启动前确认**（评审通过后处理）：
  - 断言系统首期不接入（可选增强）
  - AutoPilot 源码 Fork 远端策略（T01 依赖）
