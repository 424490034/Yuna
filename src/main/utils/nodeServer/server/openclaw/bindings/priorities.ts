/**
 * 消息路由绑定优先级更新接口
 * 批量更新绑定规则的优先级
 */
import { readOpenClawConfig, writeOpenClawConfig } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';
import type { ExtendedOpenClawConfig } from './types';
import { parseBindingId, formatErrorMessage, getBindingsFromConfig } from './types';

/* 优先级更新参数 */
interface PriorityUpdate {
  id: string;
  priority: number;
}

/* 批量更新参数 */
interface UpdatePrioritiesParams {
  priorities: PriorityUpdate[];
}

/* 响应类型 */
interface PrioritiesResponse {
  success: boolean;
  error?: string;
}

/* 更新优先级 */
export default async function updatePriorities(
  { requestBody }: LogicFuncProps<UpdatePrioritiesParams, unknown>,
): Promise<PrioritiesResponse> {
  try {
    const body = requestBody.body as UpdatePrioritiesParams | undefined;
    const priorities = body?.priorities;

    // 验证参数
    if (!Array.isArray(priorities) || priorities.length === 0) {
      return { success: false, error: 'priorities 必须是非空数组' };
    }

    // 读取配置
    const config = (await readOpenClawConfig()) as ExtendedOpenClawConfig;
    const bindings = [...getBindingsFromConfig(config)];

    /* 创建优先级映射 */
    const priorityMap = new Map<string, number>();
    for (const item of priorities) {
      const index = parseBindingId(item.id);
      if (index !== null) {
        priorityMap.set(item.id, item.priority);
      }
    }

    /* 按优先级重新排序 */
    const indexedBindings = bindings.map((binding, index) => ({
      binding,
      originalIndex: index,
      newPriority: priorityMap.get(`binding-${index}`) ?? index,
    }));

    indexedBindings.sort((a, b) => a.newPriority - b.newPriority);

    config.bindings = indexedBindings.map((item) => item.binding);
    await writeOpenClawConfig(config);

    return { success: true };
  } catch (error) {
    return { success: false, error: formatErrorMessage(error) };
  }
}
