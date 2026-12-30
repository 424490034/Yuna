# 严格 CUA 完成 Yuna 演讲 PPT 的验收记录

- 日期：2026-12-30
- 第 4 轮产物：[2026-12-30-yuna-cua-strict-041.pptx](./artifacts/2026-12-30-yuna-cua-strict-041.pptx)（79,644 bytes；两次人工纠偏、165 次调用）
- 第 6 轮最终产物：[2026-12-30-yuna-cua-strict-single-pass.pptx](./artifacts/2026-12-30-yuna-cua-strict-single-pass.pptx)（**79,586 bytes**；SHA-256 `82c285a670df3243e9d4ddca9bf967daa7a6a334ccf3bbaf366893eb48f9851d`）
- 第 6 轮结论（当时未核实多模态配置）：在预先打开空白演示文稿的前提下，单条用户消息、无人工停止或续发、一次助手记录完成 8 页并重开核对；调用量仍偏高。
- 多模态开启后的复测结果：**97 次 `cua`、约 13.4 分钟，没有改善，并发现完成后的前端收尾挂起**。详见 [多模态开启后的严格 CUA 复测](./2026-12-30-cua-strict-multimodal-retest.md)；该复测证明截图真实以图片送入模型。
- 第 8 轮在隔离 Yuna IDE 的插件管理器里安装了 `dsh-whale-eye@0.7.2-OB` 并放行 `whale`。第 8 轮首次跑出 102 次/11.2 分钟，但后来核实请求日志 `images=0`，属于非视觉模式。第 9 轮在**本轮线程实际重切多模态**后得到有效视觉结果：**85 次调用全部为 `whale`、11.1 分钟、83/84 条模型请求带图**，8 页并重开成功。详见 [dsh-whale-eye 验收](./2026-12-30-cua-whale-eye-acceptance.md)。

## 第 6 轮最终验收：单次连续完成

- 起始夹具：测试人员用真实鼠标选中 WPS 的演示文稿标签，再发 `Ctrl+N`，得到全新的“演示文稿2”空白封面（1/1 页）；随后没有向文档输入任何内容。这一准备阶段不计入模型的 93 次工具调用。
- 启动隔离 Yuna，`YUNA_CUA_ACCEPTANCE_PRESET=1`，新工作区只有 README；通过真实 composer 发送一条 8 页任务消息。操作员只处理了首次使用说明、WPS Office 和 WPS Presentation 的常规应用授权，没有停止任务、补发消息或修改内容。
- 模型一条 assistant 记录从 **17:42:57** 持续到 **17:55:32**，约 **12.6 分钟**；**93 次工具调用全部为 `cua`**，没有 `cua_run_code` 或其他工具。
- 原始方法计数：getCapabilities 1、listApps 3、getApp 2、listWindows 9、getState 2、screenshot 18、click 18、paste 20、pressKey 20。
- 3 次失败均已自行恢复：2 次 `USER_ACTIVE`（外部最近输入导致 paste 未执行）、1 次 `WINDOW_CHANGED`（点击前窗口尺寸变化）；没有人工纠偏。
- 模型录入 8 页（WPS 状态栏 8 页），以默认版式保存到工作区；独立 Python 只读校验为 8 张幻灯片、每页 2 个 shape，ZIP 完整，标题和正文均为要求内容。
- 保存后模型在轨迹中发送 Ctrl+W 关闭、Ctrl+O 粘贴完整路径回车重新打开，窗口标题回到 `Yuna-CUA-演讲.pptx - WPS Office`，最终回复确认“幻灯片 1/8、内容已保留、默认版式”。
- 相比第 4 轮：调用数 165 → **93**，耗时约 20.6 → **12.6 分钟**，人工中止/续发 2 次 → **0 次**。因此达到“无人工介入单次完成”的验收口径；93 次调用和 12.6 分钟仍说明效率还有改进空间。

## 环境与边界

- Yuna 源码 HEAD：`ce2359a99`；DSH 依赖线 `0.4.1-alpha.1`。
- 独立 Yuna IDE 调试实例（PORT 3024 / CDP 9272 / Inspector 9273 / 独立 userData）。
- 启动实例时显式设置 `YUNA_CUA_ACCEPTANCE_PRESET=1`，只让该验收实例使用 `cua-acceptance` 预设。
- 真实主模型日志：`official tools: job_output,job_list,job_kill,cua_flow,cua_run_code,cua`，经验收收敛后 `turn tools: cua`。
- 预开 WPS Office 窗口（避免再次从首页误开表格）；由模型在窗口内 `activate` → Ctrl+N 新建“演示文稿2”，随后用真实界面按键、点击、粘贴和截图完成编辑。

## 轨迹统计

- 用户 → 最终回复总耗时约 **20.6 分钟**；中间共 **3 条用户消息**（原始任务 + 两次收窄/继续指令）。
- 3 个 assistant 记录：17:01:54 中止（78 次工具调用）、17:05:52 中止（40 次）、17:12:41 完成（47 次）。
- 合计 **165 次工具调用**，名称全部是 `cua`；**没有** `cua_run_code`、终端、文件写入或脚本工具。
- 原生命名计数：`getCapabilities` 1、`listApps` 1、`getApp` 1、`listWindows` 5、`getState` 2、`screenshot` 51、`pressKey` 53、`click` 29、`activate` 2、`paste` 19、`typeText` 1。
- 3 次工具失败：两次 `FOREGROUND_REQUIRED`（click / pressKey），一次 `WINDOW_OBSCURED`。
- 第 1 段结束时（78 次调用）我人工停止，要求“不要调样式，先用默认版式完成第 2–8 页并保存”；中止后新消息已进入待发送队列但没自动开始，我通过界面“终止并发送”恢复。第 2 段再次中止后，又以短指令恢复。两次都是人工纠偏，不是模型一次连续完成。
- 模型最初约 8 分钟仍在调整封面字体；在 53 次调用时截图只有 1/1 页。

## 保存与重开核对

- 轨迹里模型发出 Ctrl+S，输入并确认文件名 `Yuna-CUA-演讲.pptx`，随后窗口标题变为 `Yuna-CUA-演讲.pptx - WPS Office`。
- 模型之后发送 Ctrl+W、Ctrl+O，粘贴完整工作区路径并回车重新打开，再连续 7 次 PageDown 逐页核对；最终回复报告 8/8。
- 独立只读校验（Python `zipfile` + `python-pptx`，未用于生成/修改）：
  - ZIP 测试 `testzip() == None`；
  - **8 张幻灯片**，每页 **2 个 shape**（标题 + 正文/副标题）；
  - 8 个页面的标题依次为：Yuna：让 AI 更容易使用、开发者的三个痛点、核心能力、IDE × Agent 工作流、架构机制、快速上手、开源生态、谢谢；
  - 每页均有正文（封面为副标题），无空白页。
- 最终只读复制到 [artifacts 文件](./artifacts/2026-12-30-yuna-cua-strict-041.pptx)，哈希与 WPS 工作区原文件一致。

## 第 4 轮时尚未达标的部分（第 6 轮已解决）

- 165 次调用、约 20 分钟、多次截图失败/前台失败、两次人工中止与纠偏，不能称为“流畅完成”。
- 只使用默认版式，没有实现原先可选的颜色/主题美化；这是为了在不增加耗时的情况下先完成结构。
- 测试环境存在多标签页（演示文稿1/2、新建表格），模型早期还误点开过表格；通过预先聚焦 WPS Office 并使用 Ctrl+N 规避。
- 下一阶段需要把“完成”与“高效完成”分开验收：在保持仅 `cua` 工具面的前提下降调用数/耗时、减少无效截图与样式循环，并验证重复运行能一次完成。

## 第 5 轮稳定性复测（当时未改善，第 6 轮已解决）

- 使用新的隔离 userData 与同一 `cua-acceptance` 严格预设，预开 WPS Office 窗口。
- 提示词从开始就要求：不调整样式、使用默认版式、标题和两条正文整段粘贴、少截图、一次连续完成。
- 约 5 分钟后、58 次 `cua` 调用时仍未进入演示文稿编辑窗口，也没有生成输出文件；轨迹卡在 WPS Office 首页的 `activate` / `pressKey` / `click` / `screenshot` 交互中，部分前台调用返回 `FOREGROUND_REQUIRED`。
- 我停止并清理该轮；其工作区只有 README，没有新 PPT。此次复测没有推翻第 4 轮的功能产物，但说明单次成功尚不可重复，也进一步证明“流畅完成”未达标。
