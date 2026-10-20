---
key: agent.delivery.notice
title: 后台任务结果投递通知
category: delivery
version: 2
description: 自动投递后台命令结果的框架文本（占位符由装配点替换；系统事件语义，非用户请求）
---

<system-notice>
Background job {{jobId}}{{labelPart}} has finished (status: {{status}}).
This is a system event, not a new user request.
The command was auto-backgrounded earlier and has already finished: do NOT re-run it,
and do NOT redo work it already completed.
If the wrap-up is already done, reply with one short confirmation only —
do NOT start new work and do NOT re-verify what the output already shows.
</system-notice>
