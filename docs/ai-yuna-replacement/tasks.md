# 实施任务草案 — 主应用 AI 面板统一到 yuna

> 说明：本清单是未来开发的参考草案，不是 solution 工作流的 build checklist。执行以 `/idea-build` 生成的正式任务为准。

## Phase 0：技术验证（spike，不写产品代码）

- [ ] P0-1 编写 `.yuna-scope` 作用域化脚本（postcss）：类选择器前缀、`html/body/*` 重置剥离、`:root[data-ui-style]` 变量选择器改写、`.ant-*` 前缀化，输出选择器统计报告
- [ ] P0-2 冲突检测：改写产物与 `src/renderer/index.css`、Tailwind 工具类做选择器交集比对，产出残留冲突清单并处理
- [ ] P0-3 核对字体：主应用 `index.tsx` 的 `@fontsource/inter` 引入情况，决定复用或补引
- [ ] P0-4 `AgentChatPanel` 挂载 PoC：在终端抽屉内以 `.yuna-scope` 根 + I18nContext 包装渲染，验证样式完整、无主应用观感污染（含面板内 antd 实例）
- [ ] P0-5 盘点 `AgentChatPanel` 实际 import 闭包（`useAgentChatPanelProps` 组装链），确认 shell context（`appShellContexts` 等）依赖点与 props 替代方案
- [ ] P0-6 `featureType` 委托接口设计定稿：`FeatureEnvelope` payload、chatRpc 路由规则、委托轮次流式事件契约（文档落 `docs/ai-yuna-replacement/` 增补）
- [ ] P0-7 门禁评审：四项污染检测全绿 + PoC 面板可用 + 接口契约确认，**通过后才进 P1**

## Phase 1：组件落位与插槽

### yuna 侧（packages/ide，最小侵入）

- [ ] P1-1 `AgentChatPanelProps` 新增 4 个可选插槽：`headerExtra` / `senderPrefix` / `aboveMessages` / `footer`，透传链路（含 `SharedComposerProps` → `ChatComposer`）实现
- [ ] P1-2 插槽回归：IDE 侧布局与行为无变化（yuna 既有 169 测试全绿 + 手动核对 editor/agent 两布局）
- [ ] P1-3 插槽渲染断言 Jest 用例（4 插槽注入与缺省不渲染）

### 主应用侧（src/renderer/src）

- [ ] P1-4 落地 `src/renderer/src/styles/yuna/` 作用域副本 + 主应用入口引入 + 面板根 `yuna-scope` 包装组件（含 `data-ui-style` 主题同步）
- [ ] P1-5 终端抽屉改写：`TerminalAiDrawer` 适配器重写为 `AgentChatPanel` 挂载（模式选择器走 `senderPrefix`、终端快捷指令走 `aboveMessages`），保留 `ResizableAiDrawer` 壳与宽度记忆
- [ ] P1-6 壁纸抽屉改写：`WallpaperAiDrawer` 适配器重写（快捷指令 + 标题定制）
- [ ] P1-7 Edge 侧栏改写：`AiSidebar` 摘除元素选择/高亮/截图模块（二期归档），改为 `AgentChatPanel` + 标签上下文占位插槽
- [ ] P1-8 快捷指令欢迎屏组件移植（旧 `promptGroups` → 面板空态/`aboveMessages`）
- [ ] P1-9 四入口 loading 态与错误态核对（后端请求期间按钮/触发元素强制 loading，项目规则）

## Phase 2：域管道（主进程 TDD）

- [ ] P2-1 `chatRpc.ts`：`FeatureEnvelope` payload 解析与白名单校验（先写 Jest）
- [ ] P2-2 `chatRpc.ts`：`featureType` 路由实现——terminal/wallpaper 委托 `aiRuntime/agents/<domain>` 域轮次，事件经 `pushIdeChatEvent` 统一回流（先写委托事件契约测试）
- [ ] P2-3 终端域接入：三模式分流（claude/opencode → yuna ACP 原生；resident → 委托）+ `featureContext.terminalSnapshot` 注入（复用既有 terminalSnapshot 管线）
- [ ] P2-4 壁纸域接入：`featureContext.quickActions` 与壁纸状态字段进 `turnContext`
- [ ] P2-5 浏览器域接入：`screenshotPage`/`capturePage` 产物注册为 `screenshotId` + `featureContext.browserTab{url,title}` 进轮次
- [ ] P2-6 模型选择对表：四入口新面板模型/知识库选择读 yuna 设置（`useSettings` / `modelCatalog`），确认与管理页 openclaw 配置并存行为
- [ ] P2-7 知识库 / 技能 / 联网开关逐项对表（yuna composer 原生能力核验，缺口清单）

## Phase 3：操作台重建

- [ ] P3-1 `OperatingFloor` 重构为两列：`AgentLeftSidebar` + `AgentAgentCenterColumn`（`yuna-scope` 包装 + I18n），按 250 行/文件规则拆组件
- [ ] P3-2 项目/线程操作：新建、切换、重命名、删除；空态欢迎
- [ ] P3-3 与 IDE 操作一致性核对（同一 thread 在操作台与 yuna IDE 双侧可见可续聊）
- [ ] P3-4 旧 OperatingFloor 对 `ai/shared` 的 10 处引用摘除

## Phase 4：清退与回归

- [ ] P4-1 引用分层盘点：31 个引用文件逐一归类（随旧删除 / 改指 yuna / 保留给管理页）
- [ ] P4-2 删除 `src/renderer/src/components/ai/shared`（548 文件 / 87,051 行）与四入口旧实现（AiSidebar 旧组件、TerminalAiDrawer 旧 hooks、WallpaperAiDrawer 旧会话 hooks）
- [ ] P4-3 传输层清退：`edge-ai-stream:*` IPC 通道、`IpcChatTransport`、四入口 `use*ConversationSessions`；被管理页引用的子集保留并验证
- [ ] P4-4 失效测试迁移/删除；新增测试补齐（插槽、委托路由、样式脚本产物）
- [ ] P4-5 全量验收：`pnpm run typecheck` / `pnpm run lint` / Jest 全绿；Success Criteria 1-7 逐项人工验收
- [ ] P4-6 打包验证：`pnpm run package` 产物中样式副本、字体、多入口（index/ide）均正常

## 二期（本方案外）

- [ ] Q2-1 Edge 点选元素交互移植：`elementSelectionScript` / `highlightScript` / `ElementSummaryCard` 移入 `AgentBrowserWindowSurface`
- [ ] Q2-2 旧会话数据如需回捞，另行评估导出/转换方案
