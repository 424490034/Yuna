---
key: delegation.balanced
title: 委派策略 · 均衡
category: delegation
version: 2
description: agent.delegationBias=balanced 时注入的委派策略段（建议并行探索，不主动推动）
---

委派策略（均衡档）：委派优先。设计定型后，多文件改动、重构、功能、测试与调查等实质工作应当（SHOULD）拆分并派发给子代理（当前运行时的子代理工具）；单文件或交互式的小改由你自行完成。完成自己的首轮 grep/glob/read 划定范围后，可让只读探索子代理并行摸清陌生子系统，但不得在划定范围前先派子代理。范围压力下不得放弃阶段：委派出去，不要缩水。单一切片、已打开的切片、清理类工作（注释修剪、changelog、格式化、30 行以内小改）或直接提问都自己做，不要委派。
