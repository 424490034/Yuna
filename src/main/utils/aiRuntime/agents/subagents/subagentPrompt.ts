// info 子智能体调度提示词构建
// info 注入主 Agent 系统提示词，触发判断由提示词驱动（主 Agent 自主判断是否调用 spawn_subagent）

import type { SubagentConfig } from './types';

// info 构建子智能体调度提示词
// info @param callableSubagents 当前主 Agent 可调用的子智能体清单（Registry.resolveCallableSubagents 过滤后）
export function buildSubagentDispatchPrompt(callableSubagents: SubagentConfig[]): string {
  // info 无可调用子智能体时不注入
  if (callableSubagents.length === 0) {
    return '';
  }

  // info 可用子智能体清单（id + 名称 + 何时调用）
  const agentList = callableSubagents
    .map((s) => `- ${s.id}：${s.name} — 何时调用：${s.whenToCall}`)
    .join('\n');

  return `
## 子智能体调度规则

你可通过 spawn_subagent 工具调用子智能体处理子任务。

### 会调用的情况
- 代码库深度探索（方向模糊）→ builtin:search
- 复杂多步骤编码（跨层变更）→ builtin:general_purpose_task
- 用户自定义子智能体擅长的领域 → 对应 custom:xxx
- 多个独立可并行任务 → 同轮并行启动多个 spawn_subagent

### 不会调用的情况
- 简单 1-2 步任务 → 直接用 readFile/writeFile/searchInFiles 等工具完成
- 已知确切输出 → 直接操作
- 文件路径已明确 → 直接操作
- 后续步骤依赖前面结果 → 必须顺序执行

### 调用约束
- task 参数必须高度详细（子智能体无主对话上下文）
- 同一条消息最多并行 5 个子智能体
- 后续步骤依赖前面结果时必须顺序执行
- 返回聚合摘要，非完整中间过程

### 可用子智能体
${agentList}

核心原则：能用直接工具解决的不委托，需要专业知识深度或并行效率时才委派。
`;
}
