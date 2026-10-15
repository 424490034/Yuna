# Brainstorm Summary: add-codecli-acp-chat（design 阶段）

> 增量更新检查点：每轮澄清或方案迭代后更新。标注【待确认】的内容在用户确认前不落入 Design Doc。

## 1. 输入基线

- open 阶段三件套（proposal/design/tasks）已获用户批准；决策记录 7 条已锁
- 参考项目：AionUi（渲染层）+ AionCore（Rust 后端）设计已完整吸收（proposal 附录 B 映射表）
- 自查核实 B.5：adapter 包已验证存在；claude-code adapter 形态为 Agent SDK 驱动

## 2. 澄清进度

| # | 问题 | 状态 | 结论 |
|---|---|---|---|
| Q-A | claude-code adapter 语义再确认 | ✅ 已确认 | **所有 ACP 形态直接复用 AionUi/AionCore 实际设计**（不自行发明）：wire 行为（resume/meta/usage 富形状/mode 切换/权限选项）以 AionCore 对应 adapter/conn 层（claude_conn.rs 等，LIVE-VERIFIED 标注）为蓝本 |
| Q-A2 | mise 安装兼容（用户补充约束） | ✅ 已确认 | adapter 型改走 **mise npm backend 装精确版本**（`npm:@agentclientprotocol/claude-agent-acp@0.89.x`）+ mise bin spawn（不用 AionCore 的 npx/托管 runtime）；native 型 mise bin + acp args 天然兼容；miseTool 推导需支持版本 pin |
| Q-A3 | 一期范围增补 | ✅ 已确认 | **OpenCode 纳入一期**（native，`opencode acp` 官方子命令，session/load 型） |
| Q-B | prompt 图片块首批 text-only | ✅ 默认生效 | text-only、图片块显式拒绝提示（用户未提异议） |
| Q-C | prelude 注入默认开关与内容 | ✅ 已确认 | **复用 AionCore 设计**：open_session_new 后标记 pendingPrelude，首条 prompt 注入 `preset_context + skill index`（默认开启，设置子开关可关）；我们的映射：preset_context=工作区路径+AGENTS.md 摘要（截断 2KB），skill index=项目 skill 清单索引 |
| Q-D | CLI plan 独立 segment 卡（不进 yuna plan 状态） | ✅ 默认生效 | 同上（用户未提异议） |

## 3. 候选方案（迭代区）

### 3.1 mise 兼容方案（Q-A2 消化）
- adapter 型安装：`install: 'npm'` + `packageName: @agentclientprotocol/claude-agent-acp` + **版本 pin 扩展**（defineCodeCliTool 推导 `npm:<pkg>@<pin>`），mise npm backend 已有 wrapper+平台二进制先例（claude CLI 同构）
- spawn：mise 解析 acpBinName（claude-agent-acp）+ acpArgs；禁 npx
- native 型：现有 mise bin + acpArgs（gemini 系/qwen/opencode）

## 4. 恢复检查点

- 澄清全部完成（Q-A/A2/A3/B/C/D ✅）
- 设计增量三节（mise 兼容 / prelude AionCore 复用 / delta spec 骨架）已获用户确认（"开始推进下一步吧"）
- **定稿状态**：本文件为最终版；后续产物：Design Doc（docs/superpowers/specs/2026-10-13-codecli-acp-chat-design.md）+ delta spec（specs/codecli-acp-chat/spec.md）
- 下一动作：写 Design Doc 与 delta spec → 自检 → 用户评审门禁 → writing-plans
