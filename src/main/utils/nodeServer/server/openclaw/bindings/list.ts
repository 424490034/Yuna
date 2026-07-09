/**
 * 消息路由绑定列表接口
 * 从 OpenClaw 配置文件读取绑定规则
 */
import { readOpenClawConfig } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';
import type { BindingRule, ExtendedOpenClawConfig } from './types';
import { isChannelBinding, generateBindingId, getBindingsFromConfig } from './types';

/* 响应类型 */
interface ListResponse {
  success: boolean;
  bindings: BindingRule[];
  totalCount: number;
  error?: string;
}

/* 获取绑定规则列表 */
async function getBindingsList(): Promise<BindingRule[]> {
  const config = (await readOpenClawConfig()) as ExtendedOpenClawConfig;
  const rawBindings = getBindingsFromConfig(config);
  const bindings: BindingRule[] = [];

  rawBindings.forEach((binding, index) => {
    if (isChannelBinding(binding)) {
      bindings.push({
        id: generateBindingId(index),
        agentId: binding.agentId,
        channel: binding.match.channel,
        accountId: binding.match.accountId,
        match: binding.match,
        comment: binding.comment,
        priority: binding.priority ?? index,
        enabled: binding.enabled ?? true,
        createdAt: Date.now() - index * 1000,
      });
    }
  });

  return bindings;
}

/* 获取绑定规则列表 */
export default async function listBindings(
  { requestBody: _requestBody }: LogicFuncProps<Record<string, unknown>, unknown>,
): Promise<ListResponse> {
  try {
    const bindings = await getBindingsList();
    return {
      success: true,
      bindings,
      totalCount: bindings.length,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      bindings: [],
      totalCount: 0,
    };
  }
}
