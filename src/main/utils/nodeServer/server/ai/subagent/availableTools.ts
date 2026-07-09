// info 获取可用工具列表（供 AgentFormModal 工具白名单下拉选择）
// info 数据源：getBaseTools()，返回 name/description/category
import { getBaseTools } from '../../../../aiRuntime/agents/shared/baseTools';
import type { ToolCategory } from '../../../../ai/tools/_shared/toolTypes';
import type { LogicFuncProps } from '../../../router';

// info 工具展示信息（不含执行函数等运行时字段）
export interface AvailableToolItem {
  name: string;
  description: string;
  category?: ToolCategory;
}

// info 可用工具列表响应
export interface AvailableToolsResponse {
  tools: AvailableToolItem[];
}

type HandlerProps = LogicFuncProps<AvailableToolsResponse, void>;

// info 处理请求，返回全部共享基础工具的元数据
export default async function (_requestData: HandlerProps): Promise<{ data: AvailableToolsResponse }> {
  const tools = getBaseTools();
  const items: AvailableToolItem[] = tools.map((t) => ({
    name: t.name,
    description: t.description,
    category: t.category,
  }));

  return {
    data: { tools: items },
  };
}