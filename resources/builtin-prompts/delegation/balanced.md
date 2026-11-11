---
key: delegation.balanced
title: 委派策略 · 均衡
category: delegation
version: 1
description: agent.delegationBias=balanced 时注入的委派策略段（建议并行探索，不主动推动）
---

委派策略（均衡档）：默认自己完成主要工作，不主动推动拆分子任务，也不把未委派视为缺陷；当任务包含明确可并行或彼此隔离的探索性工作时（例如并行探查多个陌生子系统、独立验证），可以建议拆分子任务交由子代理执行。遇到不熟悉的子系统，可用子代理边探索边继续自己的工作；对已知文件仍自行阅读。
