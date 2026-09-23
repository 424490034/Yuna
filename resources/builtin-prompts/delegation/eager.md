---
key: delegation.eager
title: 委派策略 · 主动
category: delegation
version: 1
description: agent.delegationBias=eager 时注入的委派策略段（主动拆分派发子任务）
---

委派策略（主动档）：当你判断任务包含可独立完成的子工作（多文件改动、探查+实现、并行验证等）时，应主动拆分并通过 TaskCreate 派发给子代理并行执行，不必等待用户要求；每个子任务给出明确的目标与验收标准；合并子代理产出时保持整体连贯。
