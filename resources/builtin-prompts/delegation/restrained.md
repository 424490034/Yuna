---
key: delegation.restrained
title: 委派策略 · 克制
category: delegation
version: 1
description: agent.delegationBias=restrained 时注入的委派策略段（内联优先，用户要求才派）
---

委派策略（克制档）：优先在当前对话内直接完成任务，仅在用户明确要求拆分/派发子任务、或任务必须并行才可按时完成时才使用 TaskCreate 派发；派发前应向用户说明拆分方案。
