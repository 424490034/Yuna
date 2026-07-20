// info 子智能体共享类型和工具函数
// info 供 AgentExecutionTimeline 和 MessageProcessGroup 共同使用

// info SubagentBlock Props
export interface SubagentBlockProps {
  // info 子智能体数据（来自 tool-result JSON 解析）
  agentId: string;
  agentName: string;
  task: string;
  status: 'running' | 'completed' | 'failed';
  error?: string;
  // info 子智能体内部 parts（reasoning/tool-call/tool-result）
  parts: Record<string, unknown>[];
}

// info 解析 tool-result 中的 subagentPart JSON
// info 返回值 null 表示不包含子智能体数据
export function parseSubagentPart(resultStr: string): SubagentBlockProps | null {
  try {
    const parsed = JSON.parse(resultStr);
    if (parsed && parsed.subagentPart && parsed.subagentPart.agentId) {
      const sp = parsed.subagentPart;
      return {
        agentId: sp.agentId,
        agentName: sp.agentName || sp.agentId,
        task: sp.task || '',
        status: sp.status || 'completed',
        error: sp.error,
        parts: sp.parts || [],
      };
    }
    return null;
  } catch {
    return null;
  }
}