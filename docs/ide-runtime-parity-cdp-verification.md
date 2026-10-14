# IDE 续跑驱动 / workpool 补齐 · CDP 端到端验收

> 日期：2026-10-14
> 关联：`docs/ide-runtime-parity-gap-report.md`（实现记录 §6b）
> 环境：`pnpm start:debug:ide`（CDP 9223 / inspector 9230 / userData `node_modules/.cache/yuna-debug-userdata-ide`），模型 `deepseek-v4-flash`，工作区 `yuna-cont-test`
> 驱动：`node scripts/cdp-driver.mjs --port 9223 …`

---

## 一、验收范围

| 项 | 说明 |
| --- | --- |
| P2.2 完成度探测 | 设置项 + 侧轮探测核（纯核单测 + 调度器单测） |
| mid-run todo 校准提醒 | 主轮 prepareStep 注入（纯核单测） |
| P2.3 workpool 完整移植 | 工具面 + keepAlive worker + 批量结果解析 + 设置并发上限 |
| 子代理弹框改造 | 导航列表化（对话列表风格）+ 自动跟随最新活跃子任务 |

---

## 二、结果总览

| # | 断言 | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | 调试应用正常启动（IDE 窗口就绪） | ✅ | `ready-ide.json`（mode=ide, cdpPort=9223）；`document.title === 'Yuna IDE'` |
| 2 | 设置页「执行与安全」渲染新增「子代理完成度探测」开关 | ✅ | `document.body.innerText` 含「子代理完成度探测」；开关 `aria-checked=true`（默认开） |
| 3 | 设置页渲染「工作池并发上限」选择项 | ✅ | innerText 含「工作池并发上限」 |
| 4 | `workpool` 工具端到端可调用（create→push→wait→peek） | ✅ | 对话工具卡 4 张：`create "demo" ✓ / push "demo" 2 item(s) ✓ / wait "demo" ✓ / peek "demo" ✓` |
| 5 | keepAlive worker 承接批量消息 | ✅ | 子代理详情头出现 `<workpool name="demo" batch="demo-b2">`（worker 以批次消息为任务运行） |
| 6 | 逐项结果块解析（`### ITEM <id>`） | ✅ | 终答表格：`demo#1（闭包）…`、`demo#2（纯函数）…`，模型汇报「两条 batch 均 completed，pending 0」 |
| 7 | 池排空（wait op）语义 | ✅ | `wait "demo"` 返回后 `peek` 汇总 pending 0 |
| 8 | P2.2 探测纯核 / 调度器 | ✅ | `completionProbeCore` 12 例 + `completionProbeRunner` 4 例（fake timers）全绿 |
| 9 | P2.2 运行期百分比 UI 展示 | ✅ | 子任务运行中，详情头与列表行同时显示「完成度 50%」（`运行中 \| 完成度 50% \| 10s`） |
| 10 | 子代理弹框「导航列表化」（对话列表风格） | ✅ | `.ref-agent-session-agent-row` 列表渲染 8 行；每行 `标题 \| 状态 \| 完成度% \| 耗时 \| Token` |
| 11 | 自动跟随最新活跃子任务 | ✅ | 当前选中为失败项时，新运行中子任务出现后自动切为活跃行（`运行中 \| 3s`） |
| 12 | 子任务行自动选择辅助纯函数 | ✅ | `agentSessionSelection` 单测全绿（活跃保留 / 跟随最新活跃 / 回落最近更新） |

---

## 三、说明与边界

### P2.2 运行期百分比
- 为可观测性，曾临时把首次探测延迟调到 ~5s 重跑：运行中子任务的详情头与列表行均实时显示「完成度 xx%」，验证探测侧轮 → `SubAgentSnapshotView.completionPercent` → 渲染层全链路打通。
- 生产默认仍为 **2 分钟**（退避 `[2,5,10,30,60]min`，与 omp 一致）；配合「自动跟随最新活跃子任务」，运行中子任务会自动成为面板当前项，百分比即时可见。

### 子代理弹框「导航列表化」
- 多子任务导航由下拉 `VoidSelect` 改为「对话列表风格」纵向列表（状态 lead 图标 + 标题 + 元信息：状态/完成度%/耗时/Token），点击行切换；下方详情区（transcript 回复）保持不变。
- 状态 lead 图标复用既有 `ref-agent-session-status--*` 配色（不新增硬编码颜色）；运行中图标带旋转动效。

### workpool 已知边界
- 每项结果以「整批文本 + `### ITEM <id>` 块」解析，非 schema 校验（替代 omp typed yield）。
- 池为进程内、不跨重启持久化；`wait` 由模型主动调用阻塞至排空。
- 卡片/事件降级为 `aiLogger.debug`（无 IRC）。

---

## 四、复现步骤

```powershell
pnpm start:debug:ide          # 等 node_modules/.cache/yuna-debug/ready-ide.json（mode=ide, cdpPort=9223）
node scripts/cdp-driver.mjs list --port 9223
# 设置断言：点击「Yuna 设置」→「执行与安全」，查询 innerText 含「子代理完成度探测」「工作池并发上限」
# workpool 断言：在对话输入框发送「用 workpool create demo → push 两条独立小任务 → wait → peek 汇总」
#   预期：4 张 workpool 工具卡 + 逐项结果表格
```

---

## 五、结论

- **P2.3 workpool 完整移植**：CDP 端到端 **通过**（工具面 / keepAlive worker / 批量派发 / 逐项结果解析 / 排空）。
- **设置面（P2.2 + workpool）**：CDP **通过**。
- **P2.2 完成度探测**：纯核/调度单测通过；运行期百分比 UI **通过**（详情头 + 列表行显示完成度%，配合自动跟随最新活跃子任务）。
- **子代理弹框改造**：导航列表化（对话列表风格）+ 自动跟随最新活跃子任务 **通过**。
