// info 智能体管理页前端类型
import type { CreateCustomSubagentParams } from '../../../../../../main/utils/aiRuntime/agents/subagents/types';

// info 新增/编辑表单值类型（与后端 CreateCustomSubagentParams 保持一致）
export interface AgentFormValues {
  // info 显示名称
  name: string;
  // info 英文标识（编辑时禁用）
  slug: string;
  // info 系统提示词
  systemPrompt: string;
  // info 何时调用
  whenToCall: string;
  // info 是否可作为子智能体被调用
  callableAsSubagent: boolean;
  // info 禁用工具黑名单
  disabledTools: string[];
  // info MCP 工具列表
  mcps: string[];
  // info 模型引用
  modelRef: string | null;
  // info 规划模型引用（留空 = 不启用规划模式）
  planModelRef: string | null;
  // info 小模型引用（留空 = 不启用小模型加速）
  smallModelRef: string | null;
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
    callableAsSubagent: values.callableAsSubagent,
    disabledTools: values.disabledTools,
    mcps: values.mcps,
    modelRef: values.modelRef,
    planModelRef: values.planModelRef,
    smallModelRef: values.smallModelRef,
    memory: {
      workingMemory: values.workingMemory,
      observationalMemory: values.observationalMemory,
      semanticRecall: values.semanticRecall,
    },
  };
}
