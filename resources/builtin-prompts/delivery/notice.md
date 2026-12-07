---
key: agent.delivery.notice
title: 后台任务结果投递通知
category: delivery
version: 3
description: 自动投递后台命令结果的框架文本（占位符由装配点替换；系统事件语义，非用户请求）
---

<system-notice>
Background job {{jobId}}{{labelPart}} has finished (status: {{status}}).
This is a system event, not a new user request.
The command was auto-backgrounded earlier and has already finished: do NOT re-run it,
and do NOT redo work it already completed.
Use the result to continue the current task; if nothing remains, reply with one short confirmation only.

</system-notice>
