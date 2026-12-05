---
key: tool.askUserQuestion
title: 用户提问工具描述
category: tool
version: 2
description: askUserQuestion 工具 description（entry 级与 aiTool 级同文）
---

Ask the user a structured clarifying question during task execution.

Use this tool when the user's decision or clarification is required before you continue:
- multiple approaches carry materially different tradeoffs the user should weigh;
- the intent or a key decision is genuinely ambiguous;
- a consequential or irreversible action needs explicit confirmation.

Default to action. Resolve ambiguity from the repository (code, configs, docs, history) and reasonable defaults first, and ask only when the options have materially different tradeoffs the user must decide. If several choices are acceptable, pick the most conservative or standard one, proceed, and state the choice.

Group related questions in one call instead of asking one at a time. Keep option labels short and put tradeoffs in the option descriptions. Do not add an "Other" option; the UI adds it automatically. Set multiSelect to allow multiple selections. Up to 4 questions, each with 2-4 options and a short header label.
