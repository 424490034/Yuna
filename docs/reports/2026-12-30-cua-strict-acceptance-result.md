# 严格 CUA 首次完整产出 Yuna 演讲 PPT

- 日期：2026-12-30
- 产物：[2026-12-30-yuna-cua-strict-041.pptx](./artifacts/2026-12-30-yuna-cua-strict-041.pptx)
- 大小：79,644 bytes
- SHA-256：`5cbece206e6b550e45d548c9fee6a44d2b795acb86f75db61f930a2579e42594`
- 结论：**功能闭环首次通过；“流畅”效率目标未达标。**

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

## 尚未达标的部分

- 165 次调用、约 20 分钟、多次截图失败/前台失败、两次人工中止与纠偏，不能称为“流畅完成”。
- 只使用默认版式，没有实现原先可选的颜色/主题美化；这是为了在不增加耗时的情况下先完成结构。
- 测试环境存在多标签页（演示文稿1/2、新建表格），模型早期还误点开过表格；通过预先聚焦 WPS Office 并使用 Ctrl+N 规避。
- 下一阶段需要把“完成”与“高效完成”分开验收：在保持仅 `cua` 工具面的前提下降调用数/耗时、减少无效截图与样式循环，并验证重复运行能一次完成。

## 第 5 轮稳定性复测（未改善）

- 使用新的隔离 userData 与同一 `cua-acceptance` 严格预设，预开 WPS Office 窗口。
- 提示词从开始就要求：不调整样式、使用默认版式、标题和两条正文整段粘贴、少截图、一次连续完成。
- 约 5 分钟后、58 次 `cua` 调用时仍未进入演示文稿编辑窗口，也没有生成输出文件；轨迹卡在 WPS Office 首页的 `activate` / `pressKey` / `click` / `screenshot` 交互中，部分前台调用返回 `FOREGROUND_REQUIRED`。
- 我停止并清理该轮；其工作区只有 README，没有新 PPT。此次复测没有推翻第 4 轮的功能产物，但说明单次成功尚不可重复，也进一步证明“流畅完成”未达标。
