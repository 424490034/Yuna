# CUA 批量流程（cua_flow）实现与复杂 PPT 实机观察

日期：2026-12-29

> 后续：2026-12-30 引入 `@copylee/dsh-office` 后已实际完成 9 页演讲 PPT，见 [增强插件搜索与演讲 PPT 实机验证](./2026-12-30-cua-enhancement-ppt.md)。本报告保留当时的 cua_flow 观察结果。

## 结论

- `cua_flow` 已接入 Yuna 的 Cordis / dsh-cua 链路，提供 `observe`、`apply`、`wait`、`status` 四种操作，一次调用内可完成定位、写入/勾选/选择、点击、回读与等待。
- 单元测试、静态检查通过；简单 WinForms 表单实机跑通了「一次 `cua_flow.apply` 完成多字段写入、勾选、选择、提交并回读」。
- **复杂 WPS 演示设计任务的 30 分钟观察窗口未达到期望效果**：模型没有在窗口内产出完整 PPT。停止时文件仅有 1 页、1 个全页深色矩形、没有任何文字；预期的 8 页内容型演示文稿未完成。因此本轮不把「复杂视觉设计」列为验收通过。

## 本轮实现

1. 新增 Windows-only 内置工具 `cua_flow`（`cordis:cua-flow`），位于 CUA runtime 组内，随 CUA 开关启停。
2. 工具只接受固定参数白名单；`apply` 在一次嵌套 `cua_run_code` 中完成 path → fields → checks → choices → submit → keys → 完成条件。
3. 控件名精确优先、归一化后要求唯一；写入后逐项回读；有歧义、缺失、回读不一致就停；疑似密码字段拒绝填写。
4. 折叠的 ComboBox 会自动展开后再定位选项；选择后可用控件当前值或 selected 项确认。此行为来自本轮实机观察：WPS/WinForms 的下拉框在折叠态树里不包含 ListItem。
5. `cua_flow` 补入关键安全/路由名单：GUI 预设隐藏、无头渠道一律拒绝、只读模式剥离、工具分层保持 essential。
6. 内嵌执行程序以 MIT 许可使用 `dsh-cua-suite` 的 `cua-flow-program` 改写，移除 OCR 与磁盘状态读写；完整许可文本见 `THIRD_PARTY_NOTICES.md`。

## 静态与单元验证

- `cuaFlowProgram.test.ts` + `cuaFlowTool.test.ts`：15 项通过，覆盖 observe/diff、字段/勾选/折叠下拉、回读不一致停止、歧义停止、密码拒绝、重复提交保护、wait 超时、status 锁定、参数白名单、嵌套 cua_run_code 与 builtin 注册。
- `cordisBundleOverlay.test.ts`、`channelHeadlessGateCore.desktopControl.test.ts`、`ideToolLoadModeCore.test.ts`、`ideCapabilityToolGating.test.ts`：66 项通过。
- `pnpm run lint:changed`、`pnpm run typecheck:changed`：通过。

## 简单 WinForms 表单实机测试

环境：隔离 Yuna IDE 调试实例（PORT=3016 / CDP=9250 / Inspector=9251），独立 userData；真实模型 `deepseek-v4.1-flash`；通过 IDE composer 发送用户请求，应用授权由测试人员在对话卡片点击「允许」。

- 时间：22:03:35–22:05:31，8 个工具片段（4 次 `cua_flow`、1 次 `read`、2 次 `cua_run_code`、1 次 `begin_outcome`）。
- 模型先 `cua_flow.observe` 取树，再用**一次** `cua_flow.apply` 设置两个 Edit、勾选 `启用日志`、选择 `选项=B`、点击 `保存` 并等待 `已保存`。
- `cua_flow.apply` 返回 `completed.fields=[[名称,set],[备注,set]]`、`completed.checks=[[启用日志,checked]]`、`completed.choices=[[选项,B]]`、`submitted=保存`。
- 最终 `status=unverified`：测试夹具给回执 Label 设了 `AccessibleName=保存回执`，导致 UIA 中看到的是「保存回执」而不是可见文字「已保存」，`until` 无法匹配。该夹具已改为自然 Label（不覆盖 accessible name），但没有在改后重跑同一题，故此处只把「动作与回读成功」作为实机结论，不把 `until` 端到端标记为通过。
- 复核：测试夹具的 `state2.json` 显示 `name=Grace`、`note=批量流程已生效`、`log=true`、`choice=B`、`saved=true`、`receipt=已保存`。

## 复杂 WPS 演讲 PPT 实机观察（指定窗口）

### 任务

通过真实 IDE composer 请求模型依据当前工作区 `README.md`（Yuna README，10956 bytes）制作 8 页中文开发者演讲 PPT，要求通过 WPS 演示桌面界面制作并另存为 `Yuna-演讲.pptx`，同时要求尽量减少来回调用、合并定位/输入/点击/回读/等待。任务没有指定工具名或参数。

### 时间窗口

- 开始：2026-12-29 22:19:55（用户消息时间）
- 30 分钟截止：22:49:55 —— 此时目标文件尚不存在
- 文件首次保存：22:51:47（开始后 31 分 52 秒；56,774 bytes）
- 手动停止：22:54:00（助手消息记录 22:53:57；共约 34 分 02 秒）

### 最终产出检查（python-pptx 1.0.2）

`Yuna-演讲.pptx`：

- `slides = 1`（预期 8）
- `shapes = 1`：`AUTO_SHAPE`，位置 (10160, 8255)，尺寸 12162155×6831330 EMU，铺满整页
- 填充 `#0B1220`，无文字
- 没有任何标题、正文、目录、要点或后续页面

### 工具调用画像

persisted transcript 共 122 个工具片段（全部 assistant parts）：

| 工具 | 次数 | 说明 |
| --- | ---: | --- |
| `read` | 51 | README、技能与大量截图/图像读取 |
| `run_command` | 55 | Python + pywin32/PIL 截图裁切、坐标点击、键盘与剪贴板输入 |
| `cua_run_code` | 9 | 使用 raw `cua`；其中 2 次因 WPS app handle 获取超时（120s、30s） |
| `cua_flow` | 5 | status、observe×3（一次 `app=wps` 返回 APP_NOT_FOUND）、apply×1 |
| `write` | 2 | 写 UI 自动化辅助脚本 |

`cua_flow` 实际结果：

- `status`：平台 Windows、未锁屏、25 个方法。
- `observe app="WPS Office"`：成功，46 个控件，`readLimits` 上升为 1200/32，expansions=1。
- 对话框过滤 observe：成功找到 HEX 等字段。
- `apply fields=[["HEX","0B1220"]], submit="确定", until="0B1220"`：`completed.fields=[[HEX,set]]`、`submitted=确定`，但返回 `status=unverified`；WPS 对话框关闭后实质填充仍是橙色，未提交所选颜色。工具没有误报成功。

### 结论与原因分析

1. **未达到期望**：30 分钟窗口内无 PPT 文件；到停止也只有 1 张空白深色底图，没有完成内容型 8 页 PPT 的设计与保存。
2. WPS 是自绘感很强的富客户端，UIA 树默认只有 46 个控件，布局、主题、形状和颜色面板大量依赖视觉坐标；`cua_flow` 的名称定位/回读适合表单控件，但不足以支撑整套 PPT 版式设计。
3. `cua.getApp` 对 WPS 的 `Kingsoft.Office.KPrometheus` 及绝对 exe 路径均曾超时（120s / 30s），模型很快转向 shell + Python + 系统键鼠/截图坐标。后续 55 次 `run_command` 和 51 次图像读取说明任务实际上不再由 CUA API/`cua_flow` 主导，已失去「减少模型轮次」的预期。
4. `cua_flow.apply` 的 `unverified` 行为是正确的保守回读，但如果目标控件的 `ValuePattern.SetValue` 不触发生效（WPS HEX 输入框），仅靠 `setValue` + 按钮仍不能提交，模型会切回键盘输入与坐标操作。
5. 简单表单的成功说明批处理链路、嵌套 `cua_run_code`、agent 作用域、工具授权和回读机制在真实模型下可运行；它不适合被当成「复杂视觉设计自动完成」的替代品。

## 建议

- 如果目标是**交付 PPT**：优先使用文档生成能力（或 WPS 的 COM/UNO 自动化技能）直接产生 pptx，而不是通过 UIA 点击设计面板。
- 如果目标是**验证 CUA**：继续使用有明显可访问名称的表单、保存/导出对话框等复杂但语义清晰的流程；将 PPT 视觉设计作为能力边界而不是验收用例。
- 若必须用视觉方式操作 WPS，需要提供截图能力、中心坐标动作和可重放的坐标方案，或先为 WPS 增加专用适配层；不建议用 `cua_flow` 继续堆叠 WPS 的坐标逻辑。
- `cua_flow` 后续可优先考虑：截图/区域回读、可选 `afterField` 键盘确认（Tab/Enter）或更清晰的 `unverified` 原因枚举，以减少模型对未提交字段的排查轮次。
