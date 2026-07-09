# F41-Edge AI引擎替换为AutoPilot — 产品需求文档

| 属性 | 值 |
|------|-----|
| 文档版本 | v2.0（对齐架构设计文档 v2.0 的混合迁移方案） |
| 最后更新 | 2026-07-06 |
| 状态 | 草案（修订版） |
| 关联文档 | 架构设计文档 / 接口设计文档 / F39-产品需求文档 |

> ⚠️ **v1.0 偏差说明**：v1.0 假设"整体替换 Agent 循环 + DOM 操作层"，但 AutoPilot v2 实际源码是「浏览器内自闭环 Agent」（`WebAgent` 类全权运行在浏览器内），其 `executeAgentLoop` 需要 fetch-based `AIClient` 接口，与 yuan-platform 的 Vercel AI SDK + provider compat 体系不兼容。因此 v2.0 改为**保留现有循环 + 移植 AutoPilot DOM 操作层**的混合方案。详见架构设计文档第一章。

## 一、背景与目标

### 1.1 现状问题

当前 Edge AI 的页面理解和操作能力基于 **page-agent IIFE** 注入 + 自研 Agent 循环（`edgePageAgent.ts` ~1600 行），存在以下关键问题：

| 问题 | 描述 | 严重程度 |
|------|------|:---:|
| **页面操作不可用** | 当前 page-agent IIFE 未构建/未注入，AI **完全无法操作页面**（点击/输入/滚动均失效） | 🔴 P0 |
| **快照引擎简陋** | 缺少智能剪枝、角色优先标签、运行时事件追踪、快照变化摘要等能力 | 🟡 P1 |
| **DOM 操作薄弱** | 即使 IIFE 可用，也是简化 W3C 事件模拟，缺少 Playwright 级别的事件链 | 🟡 P1 |
| **收敛不可靠** | 缺少指纹变化检测，AI 容易重复操作或漏操作（无效点击无感知） | 🟡 P1 |
| **自研代码负担** | `PageControllerBridge.ts` + 14 个工具文件 + 渲染层注入脚本，维护成本高 | 🟢 P2 |

> **关键澄清**：当前 Edge 版本的 AI **仅能进行页面信息获取（只读）**，无法进行任何页面操作。F41 的核心价值是**让 AI 真正具备页面操作能力**。

### 1.2 目标

将 Edge AI 的**页面操作能力**移植到 AutoPilot v2，实现以下目标：

1. **移植** AutoPilot 的 DOM 操作层（16 种 Playwright 级别动作）作为新的页面操作引擎
2. **新增** AutoPilot 的快照引擎（generateSnapshot + RefStore + hashID），替代简陋的 page-agent 快照
3. **新增** 快照指纹变化检测（computeSnapshotFingerprint / computeSnapshotDiff）
4. **保留** yuan-platform 的 Agent 循环（edgePageAgent.ts 的 observe→think→act），不替换为 executeAgentLoop
5. **保留** yuan-platform 特色功能：Vercel AI SDK + provider compat、技能系统、工具审批（F36）、多 Tab 只读感知、子智能体（F38）
6. **可选** 接入 AutoPilot 断言验证系统（首期不接入，后续按需启用）

### 1.3 参考项目

| 项目 | 用途 | 集成方式 |
|------|------|----------|
| **AutoPilot v2 (agentpage)** | DOM 操作层 + 快照引擎 + 指纹/差异纯函数 | npm 包 import core 纯函数；Web 层新增 RPC IIFE 注入 WebView |
| **page-agent** | 当前引擎，替换对象 | 移除 IIFE 注入与桥接层 |

## 二、用户故事

### US-01：页面自主操作

```
作为 用户
我想要 AI 能够自主操作浏览器页面（点击、输入、滚动、选择等）
以便 完成多步骤任务（如下单、填表、翻页）
```

**验收标准：**

- [ ] 场景：AI 点击普通按钮
      前提：页面有可见按钮
      当：AI 决策点击该按钮
      那么：按钮被真实点击（触发完整 pointerdown/mousedown/pointerup/mouseup/click 事件链）

- [ ] 场景：AI 操作表单
      前提：页面有表单
      当：AI 在输入框中输入文本
      那么：输入框值更新，触发 input/change 事件

- [ ] 场景：AI 操作自定义下拉框
      前提：页面有 ElementPlus/AntD 下拉框
      当：AI 选择下拉选项
      那么：下拉框展开，选项被选中

### US-02：智能任务收敛

```
作为 用户
我想要 AI 能自主判断任务是否完成
以便 不会反复执行已完成的动作
```

**验收标准：**

- [ ] 场景：任务已完成后自动停止
      前提：用户要求"点击搜索按钮"
      当：搜索按钮已被点击
      那么：AI 主动停止，不再继续操作

- [ ] 场景：重复操作拦截
      前提：某一元素已被点击多次但页面无变化
      当：AI 尝试再次点击同一元素
      那么：被无效点击拦截机制阻止，AI 换目标

### US-03：页面理解

```
作为 用户
我想要 AI 能准确理解页面结构
以便 做出正确的操作决策
```

**验收标准：**

- [ ] 场景：AI 感知页面可交互元素
      前提：页面有按钮、输入框、链接等多种元素
      当：AI 调用 page_info.snapshot
      那么：返回包含 hashID、标签名、属性、位置的结构化快照

### US-04：断言验证（可选增强，首期不接入）

> ⚠️ 对齐架构设计文档 5.3 / 接口设计文档 4.2：断言系统依赖独立的 AutoPilot `createAIClient`（fetch-based），需额外配置 AI Provider。**首期不接入**，作为后续可选增强。下方用户故事与验收标准保留供后续启用参考。

```
作为 用户
我想要 AI 能自主验证操作结果
以便 确认任务真正完成
```

**验收标准（首期不验收，后续启用时生效）：**

- [ ] 场景：AI 断言任务完成
      前提：AI 执行了若干操作，断言系统已配置独立 AI Provider
      当：AI 调用 assert 工具
      那么：通过独立 AI 请求判定任务是否完成，返回结构化结果

## 三、验收标准

### AC-1：迁移完整性（v2.0 混合方案）

> 对齐架构设计文档 v2.0：**保留 edgePageAgent 自研循环**，仅替换「DOM 操作层 + 快照引擎」，不引入 executeAgentLoop。

- [ ] AutoPilot v2 Web RPC IIFE 成功注入 WebView（`window.__ap_rpc__` 全局对象就绪，含 7 个 RPC 方法）
- [ ] AutoPilot DOM 操作层 100% 复用（14 种 action：click/hover/type/fill/select_option/press/scroll/clear/check/uncheck/set_viewport_size/upload_file/get_text/get_attr）
- [ ] AutoPilot 快照引擎接入（generateSnapshot + RefStore + hashID），替代 page-agent 简陋快照
- [ ] agentpage npm 包 core 纯函数成功 import（`computeSnapshotFingerprint` / `computeSnapshotDiff`）
- [ ] 自研 page-agent IIFE（`resources/page-controller-iife.js`）完全移除
- [ ] 自研 `PageControllerBridge.ts` 替换为 `AutoPilotBridge.ts`（~250 行）
- [ ] 渲染层注入脚本 `pageOperatorScripts/` 全部移除（不再需要渲染层注入）
- [ ] **保留** `edgePageAgent.ts` 自研循环（observe→think→act，不替换为 executeAgentLoop）
- [ ] **禁止** import `executeAgentLoop` / `createAIClient` / `WebAgent` / `ToolRegistry`（与 Vercel AI SDK 架构冲突）

### AC-2：功能保持

- [ ] 技能系统（OpenClaw Skills）正常运行
- [ ] 工具审批（F36 ToolApproval）正常运行
- [ ] **保留 observeAll 多 Tab 只读感知**（后台 Tab 仅取 url/title 摘要），页面操作限定当前选中 Tab
- [ ] Tab 切换后 `AutoPilotBridge.refreshAgent()` 正确重注入或重建 RefStore
- [ ] 流式输出正常（StreamManager + IPC，保留 edgePageAgent 的 AsyncGenerator）
- [ ] 元素高亮：操作前目标元素绿色闪烁边框（300ms 自动清除），危险操作红色边框 + 阴影（审批后清除）
- [ ] Vercel AI SDK + provider compat + reasoningEffort + per-model patch 全部不变
- [ ] 快照变化检测生效（computeSnapshotFingerprint 检测无效点击，注入提示引导换目标）

### AC-2a：可选增强与业务决策（不阻塞首期验收）

> 对齐架构设计文档 7.4 保留清单与接口设计文档工具集。以下为首期**不接入**的能力，不作为验收阻塞项：

- [ ] ~~断言系统（evaluateAssertions）~~ → 首期不接入（可选增强，需独立 AI Provider 配置，后续按需启用）
- [ ] ~~webSearchTool / webFetchTool~~ → 暂不在 Edge AI 工具集中暴露（评审门控已确认 2026-07-06，后续如需单独补充）

> **说明**：v1.0 曾将 F38 子智能体（spawn_subagent）列为弃用，但 v2.0 采用「保留现有循环」方案后，F38 不受影响，按架构 7.4 保留清单**继续保留**，不再列入弃用。

### AC-3：性能

- [ ] 首轮快照生成时间 < 500ms（普通页面）
- [ ] 一轮 Agent 循环总耗时 < 3s（不含 LLM 响应时间）
- [ ] IIFE 注入脚本体积 < 100KB（gzip）

### AC-4：安全

- [ ] 危险操作仍可被审批系统拦截
- [ ] 注入脚本不可被页面 JS 访问（通过 WebView preload 隔离）
