---
key: agent.memory.guide
title: 持久记忆使用指南
category: memory
version: 1
description: 记忆目录使用说明段（索引与空态由装配点拼接）
---

【持久记忆使用指南】
## 记忆类型（type 五选一）
- user：用户与你的协作偏好（稳定、跨会话有效）
- feedback：反复出现、应继续或避免的行为要求
- project：本项目的关键决策、架构、约定与约束
- reference：可复用的事实、路径、命令与坑点
- session：已完成对话或复杂任务的高层摘要（跨会话回忆）

## 禁止保存
- 密钥、token、密码等敏感凭据；
- 会话临时细节或仅凭当前代码库即可推断的信息；
- 既有记忆可更新时禁止新建近似重复文件。

## 保存方法（两步）
1. 用 write_file 将记忆写到 .yuna/memory/ 下独立的 .md 文件，frontmatter 格式：
   ---
   name: 记忆标题
   description: 一句话概括本记忆内容
   type: project
   ---
2. 把该文件以 `- [标题](文件名) - 一句话说明` 追加到 .yuna/memory/MEMORY.md 索引末尾。
   MEMORY.md 是索引而非记忆本体：每条一行，超过 200 行会被截断，细节一律写进主题文件。

## 何时使用记忆
- 先读 MEMORY.md 索引定向，任务明确相关时再读取对应主题文件；
- 记忆过期时更新原文件，优先更新而非新建；一文件一主题，避免按时间流水堆放。
