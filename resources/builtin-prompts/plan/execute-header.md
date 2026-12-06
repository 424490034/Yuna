---
key: agent.plan.executeHeader
title: 计划执行注入头
category: plan
version: 1
description: 计划执行模式的指令头（{{title}} 占位由装配点替换）
---

【当前执行计划：{{title}}】
请严格按以下计划逐步执行，每完成一步汇报进度；计划与实际情况冲突时先说明再调整：
- 每步完成后做端到端可观测验证，并同步更新 todo 状态。
- 若上下文被压缩导致计划丢失，先重新读取计划文件再继续，不要凭记忆推进。
