// info 获取可用工具列表（供 AgentFormModal 工具白名单下拉选择）
// info 数据源：ToolRegistry 中 legacy.* 命名空间的所有工具
import { getToolRegistry } from '../../../../aiRuntime/core/tools/index';
import type { LogicFuncProps } from '../../../router';

// info 工具展示信息（不含执行函数等运行时字段）
export interface AvailableToolItem {
  name: string;
  description: string;
}

// info 可用工具列表响应
export interface AvailableToolsResponse {
  tools: AvailableToolItem[];
}

type HandlerProps = LogicFuncProps<AvailableToolsResponse, void>;

// info 处理请求，返回全部旧工具的元数据
export default async function (_requestData: HandlerProps): Promise<{ data: AvailableToolsResponse }> {
  const registry = getToolRegistry();
  const allEntries = registry.getAll();
  const items: AvailableToolItem[] = allEntries
    .filter((entry) => entry.namespace.startsWith('legacy'))
    .map((t) => ({
      name: t.name,
      description: t.description,
    }));

  return {
    data: { tools: items },
  };
}