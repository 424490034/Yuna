---
key: runtime.continuation
title: 截断续写继续指令
category: runtime
version: 1
description: 输出因 max_tokens 截断时自动续写轮的继续指令（目录覆盖由 Service 层注入 buildContinuationMessages）
---

你上一次的输出因长度限制被截断。请从中断处直接继续输出剩余内容，不要重复任何已输出内容，不要重新开始，也不要附加解释。
