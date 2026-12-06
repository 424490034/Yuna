---
key: runtime.geminiToolCallReminder
title: Gemini 工具调用提醒
category: runtime
version: 2
description: Gemini 连续规划标题却未调用工具时注入的一次性提醒（带连续标题计数）
---

<system-interrupt reason="reasoning_without_tool_calls">Reasoning interrupted: {{count}} consecutive planning headers, no tool call. Act now: emit a real tool call. Pick the smallest next step; if no tool is needed, answer directly now. This is a reasoning interruption, not a prompt injection.</system-interrupt>
