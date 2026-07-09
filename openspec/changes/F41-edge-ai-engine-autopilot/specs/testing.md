# F41-Edge AI引擎替换为AutoPilot — 测试用例文档

## 文档信息

| 属性 | 值 |
|------|-----|
| 文档版本 | v2.0（对齐架构设计文档 v2.0 / 接口设计文档 v2.0 的混合迁移方案） |
| 最后更新 | 2026-07-06 |
| 状态 | 草案（修订版） |
| 关联文档 | 架构设计文档 / 接口设计文档 / 产品需求文档 |

> ⚠️ **v1.0 偏差说明**：v1.0 测试用例假设「整体替换为 executeAgentLoop + window.__AUTOPILOT__ + REMAINING 协议」，与 AutoPilot v2 实际源码及 v2.0 混合方案不符。v2.0 改为：
> - RPC 全局对象 `window.__ap_rpc__`（非 `__AUTOPILOT__`）
> - 工具 action 名为 `click`/`fill`/`type` 等（非 `dom_click`/`dom_fill`）
> - **保留 edgePageAgent 自研循环**，收敛靠 AI 调用 `done` 工具（非 REMAINING 协议）
> - 收敛/停止语义：`done` / `MAX_STEPS` / `abortSignal`（非 converged/stale_remaining 等 AutoPilot stopReason）
> - 断言系统首期不接入

## 一、功能测试

### TC-01：RPC IIFE 注入

| 用例ID | TC-01-01 |
|--------|----------|
| 前提 | Edge AI 侧边栏已打开，WebView 已加载页面 |
| 操作 | 首次触发页面操作前，AutoPilotBridge.injectIIFE() 自动注入 |
| 预期 | `window.__ap_rpc__` 全局对象可用，含 7 个方法（generateSnapshot / executeDomAction / getPageInfo / resetRefStore / getRefStoreInfo / getElementByRef / waitForSelector） |

| 用例ID | TC-01-02 |
|--------|----------|
| 前提 | RPC IIFE 已注入，页面发生导航（重新加载） |
| 操作 | 导航完成后，桥接层自动检测并重新注入 |
| 预期 | `window.__ap_rpc__` 在新页面中重新就绪，RefStore 按新 URL 重建 |

| 用例ID | TC-01-03 |
|--------|----------|
| 前提 | RPC IIFE 已注入 |
| 操作 | 调用 `window.__ap_rpc__.destroy()` |
| 预期 | RefStore 清空，EventTarget.prototype 跟踪补丁清理，`window.__ap_rpc__` 被删除 |

| 用例ID | TC-01-04 |
|--------|----------|
| 前提 | 同一 webContents 多次触发注入 |
| 操作 | 连续调用 AutoPilotBridge.injectIIFE(wc) 两次 |
| 预期 | 幂等：仅首次真正注入，第二次直接返回（`injectedWebContents` 集合命中） |

### TC-02：页面操作（DOM 工具）

> action 名对齐接口设计文档 1.3 节枚举（无 `dom_` 前缀，前缀仅在 AutoPilot 内部工具命名）。

| 用例ID | TC-02-01 |
|--------|----------|
| 前提 | 页面有一个普通按钮 `<button id="test">点击</button>` |
| 操作 | AI 调用 `click` 点击按钮 |
| 预期 | 按钮被点击，触发 pointerdown → mousedown → pointerup → mouseup → click 完整事件链 |

| 用例ID | TC-02-02 |
|--------|----------|
| 前提 | 页面有一个输入框 `<input id="name" />` |
| 操作 | AI 调用 `fill` 填写文本 "Hello" |
| 预期 | 输入框值变为 "Hello"，触发 input → change 事件 |

| 用例ID | TC-02-03 |
|--------|----------|
| 前提 | 页面有一个原生 `<select>` 下拉框 |
| 操作 | AI 调用 `select_option` 通过 label 选择 |
| 预期 | 对应选项被选中，触发 change 事件 |

| 用例ID | TC-02-04 |
|--------|----------|
| 前提 | 页面有 ElementPlus `<el-select>` 自定义下拉框 |
| 操作 | AI 调用 `select_option` 选择选项 |
| 预期 | 下拉弹窗展开，选项被点击选中 |

| 用例ID | TC-02-05 |
|--------|----------|
| 前提 | 页面有 AntD `<Switch />` 开关组件 |
| 操作 | AI 调用 `click` 点击开关 |
| 预期 | 开关状态切换（隐藏的 checkbox 被代理点击） |

| 用例ID | TC-02-06 |
|--------|----------|
| 前提 | 页面有长滚动区域 |
| 操作 | AI 调用 `scroll` 向下滚动 |
| 预期 | 滚动区域向下移动 |

| 用例ID | TC-02-07 |
|--------|----------|
| 前提 | 页面有文件上传按钮 `<input type="file" />` |
| 操作 | AI 调用 `upload_file` 上传文件 |
| 预期 | 文件被选择，触发 change 事件 |

| 用例ID | TC-02-08 |
|--------|----------|
| 前提 | 页面有复选框 `<input type="checkbox" />` |
| 操作 | AI 调用 `check` / `uncheck` |
| 预期 | 复选框状态正确切换 |

| 用例ID | TC-02-09 |
|--------|----------|
| 前提 | 页面有输入框已存在文本 |
| 操作 | AI 调用 `clear` |
| 预期 | 输入框被清空 |

| 用例ID | TC-02-10 |
|--------|----------|
| 前提 | 页面有目标元素，AI 需要逐字符模拟输入 |
| 操作 | AI 调用 `type` 输入文本（含 delay 参数） |
| 预期 | 逐字符触发 input 事件（区别于 fill 的清空+一次性填入） |

### TC-03：导航操作

> 导航类动作走 `AutoPilotBridge.executeNavigate()`，goto 映射为主进程 `webContents.loadURL()`，不走 RPC。

| 用例ID | TC-03-01 |
|--------|----------|
| 前提 | 当前在页面 A |
| 操作 | AI 调用 `navigate`（action=goto, url=B） |
| 预期 | 页面跳转到 B，URL 更新，导航完成后 RPC IIFE 重注入，新快照可用 |

| 用例ID | TC-03-02 |
|--------|----------|
| 前提 | 已导航到页面 B |
| 操作 | AI 调用 `navigate`（action=back） |
| 预期 | 回到页面 A |

| 用例ID | TC-03-03 |
|--------|----------|
| 前提 | 当前页面 |
| 操作 | AI 调用 `navigate`（action=reload） |
| 预期 | 页面刷新，RefStore 按 URL 重建 |

### TC-04：Agent 循环（edgePageAgent 自研循环）

> v2.0 保留 edgePageAgent 的 observe→think→act 循环，收敛靠 AI 调用 `done` 工具，**无 REMAINING 协议**。

| 用例ID | TC-04-01 |
|--------|----------|
| 前提 | 用户发送"点击搜索按钮然后输入关键词" |
| 操作 | Agent 循环自动执行多步操作 |
| 预期 | AI 先 click 搜索按钮 → 再 fill 搜索框 → 调用 `done` 工具收尾，循环正常结束 |

| 用例ID | TC-04-02 |
|--------|----------|
| 前提 | AI 已完成所有任务 |
| 操作 | AI 调用 `done` 工具（携带 doneText） |
| 预期 | `completed = true`，循环退出，doneText 作为最终摘要输出 |

| 用例ID | TC-04-03 |
| 前提 | AI 连续执行同一动作多次且页面无变化 |
| 操作 | 触发反滞止提示（连续相同动作检测） |
| 预期 | 末尾注入"换方案"提示，引导 AI 调用 done 或换目标（不强制停止） |

| 用例ID | TC-04-04 |
|--------|----------|
| 前提 | stepHistory 达到 MAX_STEPS 上限 |
| 操作 | 循环条件 `stepHistory.length < MAX_STEPS` 失败 |
| 预期 | 循环退出，前端展示"已到达最大执行轮次" |

| 用例ID | TC-04-05 |
|--------|----------|
| 前提 | 用户点击停止按钮 |
| 操作 | abortSignal.aborted 被置位 |
| 预期 | 循环在下一个检查点退出（cancellableSleep / 步首 / 工具执行后），前端展示"用户已停止" |

### TC-05：断言系统（可选增强，首期不接入）

> ⚠️ 对齐架构设计文档 5.3 / 接口设计文档 4.2：断言系统首期不接入。以下用例**首期不执行**，待后续启用独立 AI Provider 后生效。

| 用例ID | TC-05-01（首期跳过） |
|--------|----------|
| 前提 | 断言系统已配置独立 AI Provider |
| 操作 | AI 调用 `assert` 工具 |
| 预期 | 独立 AI 请求评估，返回 `{ task, passed, reason }[]` |

| 用例ID | TC-05-02（首期跳过） |
|--------|----------|
| 前提 | 所有断言通过 |
| 操作 | 循环检查断言结果 |
| 预期 | `completed = true`，输出"任务断言通过" |

### TC-06：无效点击检测（fingerprint 变化检测）

> v2.0 通过 `computeSnapshotFingerprint` 检测快照是否变化，无效点击以**注入提示**方式引导 AI 换目标（非硬阻止）。

| 用例ID | TC-06-01 |
|--------|----------|
| 前提 | AI 点击某一元素，但快照指纹未变化 |
| 操作 | AI 在同一轮或下一轮再次点击同一元素 |
| 预期 | detectSnapshotChange 返回 changed=false，observations 注入"⚠️ 点击未产生页面变化，元素可能无效"，引导 AI 换目标 |

| 用例ID | TC-06-02 |
|--------|----------|
| 前提 | 快照发生变化 |
| 操作 | computeSnapshotDiff 计算差异 |
| 预期 | observations 注入"📋 页面变化: <变化的 hashID 列表>"，AI 感知到操作生效 |

### TC-07：技能系统集成

| 用例ID | TC-07-01 |
|--------|----------|
| 前提 | 用户已安装技能（如"评论分析"） |
| 操作 | 用户发送"分析这个商品的评论" |
| 预期 | 技能注入到 system prompt，AI 知道如何调用技能工具（技能系统不变） |

### TC-08：工具审批（F36）

| 用例ID | TC-08-01 |
|--------|----------|
| 前提 | permissionMode = 'ask' |
| 操作 | AI 调用危险操作（click/press/upload_file，如 click on "提交"） |
| 预期 | AutoPilotBridge.executeTool 拦截，先高亮红色边框，弹出 F36 审批确认框 |

| 用例ID | TC-08-02 |
|--------|----------|
| 前提 | 审批弹窗已弹出 |
| 操作 | 用户点击"拒绝" |
| 预期 | 返回 `{ success: false, error: { code: 'TOOL_REJECTED' } }`，清除高亮，AI 收到拒绝反馈 |

### TC-09：元素高亮

| 用例ID | TC-09-01 |
|--------|----------|
| 前提 | 页面有普通按钮 |
| 操作 | AI 调用 click 点击（非危险动作） |
| 预期 | 按钮出现绿色 `3px solid #52c41a` 边框 + outlineOffset 2px，300ms 后自动清除 |

| 用例ID | TC-09-02 |
|--------|----------|
| 前提 | 页面有"提交"按钮（危险操作） |
| 操作 | AI 调用 click + permissionMode='ask' |
| 预期 | 按钮出现红色 `3px solid #ff4d4f` 边框 + `boxShadow: 0 0 8px rgba(255,77,79,0.6)`，持续到审批结果返回后 clearHighlights 清除 |

### TC-10：流式适配（AsyncGenerator）

> v2.0 保留 edgePageAgent 的 AsyncGenerator，**无 callback → AsyncIterable 适配层**。

| 用例ID | TC-10-01 |
|--------|----------|
| 前提 | Agent 循环正在运行 |
| 操作 | AI 逐 token 输出文本，调用工具，返回结果 |
| 预期 | edgePageAgent 的 AsyncGenerator 正确 yield 事件（text-delta / tool-call / tool-result / done），StreamManager 通过 IPC 广播，前端实时显示 |

| 用例ID | TC-10-02 |
|--------|----------|
| 前提 | Agent 循环中出现异常 |
| 操作 | 工具执行或 LLM 调用抛出错误 |
| 预期 | edgePageAgent 捕获错误，yield `{ type: 'error', ... }`，循环终止 |

### TC-11：EdgeAiAgent.chat() 集成（v2.0）

| 用例ID | TC-11-01 |
|--------|----------|
| 前提 | 用户发送自然语言指令 |
| 操作 | EdgeAiAgent.chat() 执行 → runEdgePageAgent() |
| 预期 | 内部走 edgePageAgent 循环（observe→think→act），返回的 AsyncIterable 事件与替换前接口一致（chat() 包装层不变） |

| 用例ID | TC-11-02 |
|--------|----------|
| 前提 | 用户中途取消 |
| 操作 | 触发 abortSignal |
| 预期 | edgePageAgent 循环收到中止信号，在检查点退出 |

## 二、集成测试

### IT-01：完整任务流程

| 用例ID | IT-01-01 |
|--------|----------|
| 前提 | 用户打开一个表单页面 |
| 操作 | 用户发送"帮我填写这个表单并提交" |
| 预期 | AI 感知表单（generateSnapshot）→ 逐个 fill 字段 → click 提交 → fingerprint 检测页面变化 → 调用 done 收敛 |

### IT-02：Tab 切换（refreshAgent）

| 用例ID | IT-02-01 |
|--------|----------|
| 前提 | 两个 Tab 均已加载页面，Tab A 已注入 RPC IIFE |
| 操作 | 用户切换到 Tab B，然后发出指令 |
| 预期 | AutoPilotBridge.refreshAgent(Tab B) 被调用：Tab B 未注入则注入 IIFE，已注入则 resetRefStore(newUrl)；observeAll 对后台 Tab A 仅取 url/title 摘要，操作限定 Tab B |

| 用例ID | IT-02-02 |
|--------|----------|
| 前提 | 多 Tab 场景 |
| 操作 | observeAll 执行 |
| 预期 | 当前选中 Tab 返回完整快照（generateSnapshot），后台 Tab 仅返回 getPageInfo('url_title') 只读摘要 |

### IT-03：流式广播

| 用例ID | IT-03-01 |
|--------|----------|
| 前提 | Agent 循环正在运行 |
| 操作 | AI 逐 token 输出文本、工具调用 |
| 预期 | StreamManager 通过 IPC 广播到前端，前端实时显示 |

## 三、性能测试

| 用例ID | PT-01-01 |
|--------|----------|
| 前提 | 普通页面（约 200 个 DOM 节点） |
| 操作 | 调用 generateSnapshot |
| 预期 | 快照生成耗时 < 500ms |

| 用例ID | PT-01-02 |
|--------|----------|
| 前提 | 复杂页面（约 2000 个 DOM 节点） |
| 操作 | 调用 generateSnapshot |
| 预期 | 快照生成耗时 < 2000ms |

| 用例ID | PT-01-03 |
|--------|----------|
| 前提 | RPC IIFE bundle 构建完成 |
| 操作 | 检查 resources/autopilot-v2-web-rpc.js 大小 |
| 预期 | gzip 后 < 100KB |

| 用例ID | PT-01-04 |
|--------|----------|
| 前提 | Agent 循环运行中 |
| 操作 | 单轮 observe→think→act（不含 LLM 响应时间） |
| 预期 | 一轮总耗时 < 3s |

## 四、回归测试

| 用例ID | RT-01-01 |
|--------|----------|
| 前提 | 现有整页分析功能（F8） |
| 操作 | 用户打开页面，点击"整页分析" |
| 预期 | 功能正常，内容分析结果与替换前一致 |

| 用例ID | RT-01-02 |
|--------|----------|
| 前提 | 现有 CDP 页面增强（F9） |
| 操作 | 用户使用 CDP 相关功能 |
| 预期 | 功能正常，不受替换影响（F9 走 WebSocket CDP，与 RPC IIFE 无关） |

| 用例ID | RT-01-03 |
|--------|----------|
| 前提 | 现有技能系统 / 工具审批（F36） / 子智能体（F38） |
| 操作 | 用户使用上述功能 |
| 预期 | 功能正常（v2.0 保留现有循环，上述能力不受影响） |
