/**
 * 消息路由绑定统计接口
 */
import { readOpenClawConfig } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';
import type { ExtendedOpenClawConfig } from './types';
import { isChannelBinding, getBindingsFromConfig } from './types';

/* 统计信息 */
interface BindingStats {
  totalBindings: number;
  enabledBindings: number;
  disabledBindings: number;
  bindingsByChannel: Record<string, number>;
  bindingsByAgent: Record<string, number>;
}

/* 响应类型 */
interface StatsResponse {
  success: boolean;
  stats: BindingStats;
  error?: string;
}

/* 默认统计 */
const defaultStats: BindingStats = {
  totalBindings: 0,
  enabledBindings: 0,
  disabledBindings: 0,
  bindingsByChannel: {},
  bindingsByAgent: {},
};

/* 获取绑定统计信息 */
export default async function getBindingStats(
  _props: LogicFuncProps<Record<string, unknown>, unknown>,
): Promise<StatsResponse> {
  try {
    const config = (await readOpenClawConfig()) as ExtendedOpenClawConfig;
    const bindings = getBindingsFromConfig(config);

    let totalBindings = 0;
    let enabledBindings = 0;
    let disabledBindings = 0;
    const bindingsByChannel: Record<string, number> = {};
    const bindingsByAgent: Record<string, number> = {};

    bindings.forEach((binding) => {
      if (isChannelBinding(binding)) {
        totalBindings++;

        // 统计启用/禁用数量
        if (binding.enabled !== false) {
          enabledBindings++;
        } else {
          disabledBindings++;
        }

        // 按渠道统计
        const channel = binding.match.channel;
        bindingsByChannel[channel] = (bindingsByChannel[channel] || 0) + 1;

        // 按 Agent 统计
        const agentId = binding.agentId;
        bindingsByAgent[agentId] = (bindingsByAgent[agentId] || 0) + 1;
      }
    });

    return {
      success: true,
      stats: {
        totalBindings,
        enabledBindings,
        disabledBindings,
        bindingsByChannel,
        bindingsByAgent,
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      stats: defaultStats,
    };
  }
}
