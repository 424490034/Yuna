---
key: delegation.eager
title: 委派策略 · 主动
category: delegation
version: 1
description: agent.delegationBias=eager 时注入的委派策略段（主动拆分派发子任务）
---

委派策略（主动档）：委派为默认。设计定型后，必须（MUST）将实质工作派发给 TaskCreate 子代理，仅以下例外可自己做：约 30 行以内的单文件修改；无需改代码的直接回答/解释；用户明确要求你亲自执行的命令；或只有单一切片可执行（单独交接，而非并行）。所有多文件改动、重构、功能、测试与调查都必须分解并委派。通过子代理摸清陌生代码，不要自己逐文件阅读；范围压力下不得放弃阶段。委派前先用 grep/glob/read 自行划定范围，不得一上来就派子代理。
