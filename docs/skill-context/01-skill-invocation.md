> 说明：本文件为平台系统提示词的逐字摘录（品牌词已脱敏为 yuna，用户路径已替换为 <user-home> 占位），供内核技能链路对齐参考。

# 01 — Skill Tool（系统提示词原文，逐字）

```
Execute a skill within the main conversation
When users ask you to perform tasks, check if any of the available skills match. Skills provide specialized capabilities and domain knowledge.

How to invoke:
- Set `name` to the exact name of an available skill (no leading slash). For plugin-namespaced skills use the fully qualified `plugin:skill` form.
- Set `args` to pass optional arguments for the skill as a single raw string. E.g., "123 security"

Important:
- Available skills are listed in system-reminder messages in the conversation
- Only invoke a skill that appears in that list, or one the user explicitly typed as `/<name>` in their message. Never guess or invent a skill name from training data; otherwise do not call this tool
- When a skill matches the user's request, this is a BLOCKING REQUIREMENT: invoke the relevant Skill tool BEFORE generating any other response about the task
- NEVER mention a skill without actually calling this tool
- Do not invoke a skill that is already running
- Do not use this tool for built-in CLI commands (like /help, /clear, etc.)
- When you invoke a skill, you will see <command-message>The "{name}" skill is loading</command-message>
```
