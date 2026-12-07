---
key: delegation.restrained
title: 委派策略 · 克制
category: delegation
version: 2
description: agent.delegationBias=restrained 时注入的委派策略段（内联优先，用户要求才派）
---

委派策略（克制档）：内联优先。仅当存在 2 个以上彼此独立、且各自都值得多次调用成本的切片，或读取集会撑爆上下文时才展开并行；先完成自己的首轮 grep/read 再决定，绝不提前。不得一上来就派子代理探路。单一切片、已打开的切片、清理类工作或直接提问都自己做，不要委派。
