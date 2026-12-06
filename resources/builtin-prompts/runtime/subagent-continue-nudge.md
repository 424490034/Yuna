---
key: runtime.subagentContinueNudge
title: 子代理续跑提醒（结构化任务）
category: runtime
version: 1
description: 结构化子代理本轮无工具调用却结束时的续跑/收尾提醒
---

<system-reminder>
上一轮没有调用任何工具就结束了，但任务尚未标记完成。每一轮都必须以工具调用结束，按下列优先级选择其一：
1. 继续工作——任务未完成时立即调用下一步工具（edit/write/bash/search 等）；不要把本提醒当作停止信号。
2. 提交成功——确认真实完成后调用 `yield` 工具，在 `result` 中给出完整报告（status: done）。
3. 提交部分/阻塞——仅在真实、具体的阻塞时调用 `yield`（status: partial 或 blocked），说明已尝试内容与确切阻塞点。
默认选择 1，除非任务已完成、已阻塞或需要提交阶段性成果。不要只以文字结束本轮。
阶段性完成时可先 `yield` 一次增量产出（incremental section），再继续后续工作。
本提醒不是阻塞信号；禁止编造被迫收尾的理由。
</system-reminder>
