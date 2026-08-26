# Tasks: edge-browser-playwright-rewrite

// info: 以 VS Code 架构为蓝本整体替换模型浏览器操作内核的任务清单（阶段 0 PoC 先行；自底向上新建完整内核，验收通过后一次性切换并删除全部旧实现，不做缝缝补补）。

## 阶段 0 · PoC（先行，成败均先汇报）

- [x] 1. PoC：CDP transport 可行性验证（临时脚本，不进主分支产物）
  - 实现：webContents.debugger.attach('1.3') + 最小 transport + playwright.chromium.connectOverCDP。
  - 验证项：①拿到 Page（targetId 匹配）②ariaSnapshot({mode:'ai'}) 输出快照（含中文页面）③locator.click/fill 生效（界面可见）④console/pageerror 事件可收 ⑤CDP CSS.getMatchedStylesForNode 返回。
  - 交付：代码 + 输出样例 + 通过/失败结论。失败即停（R1/R2），不换方案硬做。
  - 对应验收：A1 前置。
  - 结果：PASS（poc-report.md 13 项全部通过）

## 阶段 1 · 新内核建设（自底向上，全部为新文件，不动旧代码）

- [x] 2. 基础层：types.ts + cdpTransport.ts
  - EdgeCdpTransport 契约、attach/detach、消息类型守卫、EDGE_CDP_ATTACH_CONFLICT/EDGE_CDP_MESSAGE_INVALID 错误。
  - 验收：PoC 代码固化 + 单测（消息校验/冲突分支）。
- [x] 3. 会话层：edgePlaywrightService.ts
  - conversationId → PlaywrightSession（browser/context/tabs/lastActivityAt）；惰性初始化并发去重；Page↔tabId targetId 轮询匹配（5s deadline）；30min 自动销毁；webContents destroyed 摘除。
  - 验收：A2、A3（部分）。
- [x] 4. 感知层：playwrightTab.ts
  - 事件环形缓冲（console error/warning、pageerror、requestfailed、download，各 10 条）；导航后清空；getSummary（策略拦截 + 标题/URL/对话框/事件/快照）；safeRunAgainstPage（对话框拒绝、dialog 赛跑、filechooser 接管、动作后稳定等待 load 10s/资源 5s）。
  - 验收：A4（部分）、B1、B3、D1、F2（部分）。
- [x] 5. 工具层：tools/ 10 工具 + index.ts 新注册表
  - page_open_page/read_page/screenshot_page/navigate_page/click_element/type_in_page/hover_element/drag_element/handle_dialog/run_playwright_code；AnyAgentTool + zod；forceApproval 对齐；element 描述用于审批展示；截图走 Playwright（JPEG）；run_code vm 编译 + 5s 超时。标准 tool-call 范式（对齐 VS Code），不建旧宏工具映射桥。
  - 验收：E1、E2、E3、E4（部分）、F3。
- [x] 6. 新自循环 agent：edgePlaywrightAgent.ts + agentLoop.ts + promptTemplates.ts
  - getSummary 注入观察 → streamText → 标准 tool-call 直接执行 → 循环；步数上限/重复告警/快照 diff 无效动作检测；后台 tab 轻量 url/title；switch_tab 走 edgeIpcBridge tab 管理；finally disposeSession。复用 EdgeAiAgent 外壳（wrapEdgeChatWithSession）。
  - 验收：A1、B2、G2。

## 阶段 2 · 能力补全（新内核内）

- [x] 7. deferred result：deferredResults.ts
  - DeferredResultEntry 表 + 5min 清理 + waitForDeferredResult 续等；DialogInterruptedError 挂起路径接入 safeRunAgainstPage 与 run_code。
  - 验收：E4、A4。
- [x] 8. CSS 元素上下文：elementContext.ts + cssCompressor.ts + 单测
  - CDP 提取流程（describeNode/getBoxModel/getOuterHTML/setChildNodes 链/getMatchedStylesForNode/getComputedStyleForNode）；压缩纯函数（简写合并/border 合并/默认值丢弃/background 折叠/逗号列表嵌套/继承过滤/变量收集）；jest 单测全覆盖。
  - 验收：C1、C2、C3。
- [x] 9. 控制台全量日志
  - 全量 console 缓冲导出接口（对齐 getConsoleLogs），按页隔离。
  - 验收：D2。
- [x] 10. 安全模型：networkFilter.ts + 共享确认 + DevTools 冲突
  - allowed/denied 域名（deny 优先，file:// 放行）三接入点（open/动作前/getSummary）；未共享页面拒绝；attach 冲突让渡重连自愈。
  - 验收：F1、F2、F4。

## 阶段 3 · 一次性切换与删除（新内核验收通过后执行）

- [x] 11. 切换 + 删除旧实现
  - 同一切换点：EdgeAiAgent 工具集与循环入口指向 edgePlaywright/；随后删除——主进程：edgePageAgent 自循环、agentStepTool、pageActionSchemas/Errors、autoPilotBridge、autopilot-src/、PageControllerBridge、autopilotHelpers、autopilotDomTools、pageExecuteJavaScriptTool/pageGotoTool/pageScreenshotTool、autopilot-v2-web-rpc.js、edge:page-action/edge:page-perceive 通道；渲染层：pageOperator、pageOperatorScripts/、useEdgePageActionIpc 动作部分。每删一批 grep 验证无残留引用。
  - 验收：G3。
- [x] 12. 回归验收
  - briefing 第七节 A1-G4 逐条验证并记录（代码位置/测试/运行样例）；Edge UI（地址栏/书签/历史/标签栏/AiSidebar）无回归；typecheck/lint 通过；playwright-core 固定 1.62.1 + 升级注意事项（AI 快照实验 API）记录。
  - 验收：G1、G4。
  - 报告：`acceptance-report.md`（A1-G3 达成；F4 部分实现，DevTools 冲突缺友好提示，见遗留）
