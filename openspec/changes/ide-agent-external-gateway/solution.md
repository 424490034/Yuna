# 方案索引 — IDE 对外智能体网关（MCP + Skill 双形态）

本 change 为 `workflow: solution`（方案模式），正式方案文档位于：

- **`docs/ide-agent-external-gateway/solution.md`**（权威方案）

## 摘要

把 yuna IDE 智能体能力（工作区 / 会话历史 / 取输出 / 提交）以 **MCP + Skill 双形态**对外提供，供 **hermes / openclaw** 调用：

- **MCP 为主**：yuna in-process 内置 server `yuna-ide-agent`，双传输 streamableHttp（`/agent-api/mcp`）+ stdio shim。
- **Skill 为辅**：`SKILL.md` 双落点（`.yuna/skills/` + `~/.openclaw/skills/`）。
- **交付通道**：扩展 packages/ide 编码 CLI 注入链路（`buildPlatformMcpForCli` / `buildConfigFiles`），按 `shareWithOpenclaw` 过滤，**安装感知**（未安装不阻塞 + 可复制片段）。
- **鉴权**：复用 `/agent-api` + `ApiKeyManager`。
- **调用身份**：**隐藏 `openclaw-editor` 窗口（`show:false`，一窗多线程）**，用户不可见。
- **权威数据纪律**：Node API 取整段为准；WS 仅过程信号（规避 20k 尾部截断）。
- **门闭环**：只读工具自动放行，其余挂起等外部回执。

## 相关产物

- `openspec/changes/ide-agent-external-gateway/proposal.md` — Why / What
- `openspec/changes/ide-agent-external-gateway/design.md` — 高层架构决策
- `openspec/changes/ide-agent-external-gateway/tasks.md` — 实施任务草案
- `docs/ide.md` — 对外智能体网关（方案 B）基线设计
