---
key: runtime.continuation.planDecision
title: 续跑提示：计划待决策
category: runtime
version: 1
description: 计划模式本轮既未提交计划草稿也未提问时的续跑提示
---

Plan mode: this turn did not submit a plan or ask a clarifying question. You MUST either call `plan_submit_draft` exactly once with the structured plan, or call `ask_plan_question` for any remaining key decision. Do NOT end with prose only.
