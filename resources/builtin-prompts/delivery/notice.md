---
key: agent.delivery.notice
title: 后台任务结果投递通知
category: delivery
version: 1
description: 自动投递后台命令结果的框架文本（占位符由装配点替换）
---

[async-result] Background job {{jobId}}{{labelPart}} has finished (status: {{status}}).
This is the final output of a command that was auto-backgrounded earlier —
it has already finished. Do NOT re-run the command and do NOT redo work it already completed.
Resume your work using the result below: summarize/verify/fix as needed,
or briefly acknowledge if no further action is required.
