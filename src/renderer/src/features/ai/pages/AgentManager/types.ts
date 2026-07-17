// info 智能体管理页前端类型
import type { CreateCustomSubagentParams, McpMode } from '../../../../../../main/utils/aiRuntime/agents/subagents/types';

// info 新增/编辑表单值类型（与后端 CreateCustomSubagentParams 对齐）
export interface AgentFormValues {
  // info 显示名称
  name: string;
  // info 英文标识（编辑时禁用）
  slug: string;
  // info 系统提示词
  systemPrompt: string;
  // info 何时调用
  whenToCall: string;
  // info 调用权限（5 个主 Agent）
  allowedCallers: string[];
  // info 工具白名单
  tools: string[];
  // info MCP 服务器白名单
  mcpServers: string[];
  // info MCP 模式（auto=自动，manual=手动选择，disabled=禁用）
  mcpMode: McpMode;
  // info 模型引用
  modelRef: string | null;
  // info 记忆配置
  workingMemory: boolean;
  observationalMemory: boolean;
  semanticRecall: boolean;
}

// info 表单转请求参数
export function formValuesToParams(values: AgentFormValues): CreateCustomSubagentParams {
  return {
    name: values.name,
    slug: values.slug,
    systemPrompt: values.systemPrompt,
    whenToCall: values.whenToCall,
    tools: values.tools,
    mcpServers: values.mcpServers,
    mcpMode: values.mcpMode,
    modelRef: values.modelRef,
    allowedCallers: values.allowedCallers as CreateCustomSubagentParams['allowedCallers'],
    memory: {
      workingMemory: values.workingMemory,
      observationalMemory: values.observationalMemory,
      semanticRecall: values.semanticRecall,
    },
  };
}
