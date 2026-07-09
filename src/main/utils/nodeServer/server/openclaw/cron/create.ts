import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';
import { normalizeCronDelivery, normalizeScheduleInput } from './utils';
import type { CronCreateInput } from './types';

/**
 * 创建 Cron 定时任务
 * @param props 请求参数，包含 CronCreateInput 类型的请求体
 * @returns 创建的 Cron 任务信息
 */
export default async function ({ requestBody }: LogicFuncProps<CronCreateInput, unknown>) {
  const manager = getGatewayManager();
  const input = requestBody.body;

  // 构建完整的 Cron 任务参数格式
  // agentId 必须显式传递，默认 'main'，否则 Gateway 无法初始化 isolated agent 会话
  // schedule 支持纯 cron 字符串或结构化 CronSchedule（at/every/cron），统一归一化
  const cronParams = {
    name: input.name,
    schedule: normalizeScheduleInput(input.schedule),
    payload: { kind: 'agentTurn', message: input.message },
    enabled: input.enabled ?? true,
    wakeMode: 'next-heartbeat',
    sessionTarget: 'isolated',
    agentId: input.agentId || 'main',
    delivery: normalizeCronDelivery(input.delivery),
  };

  return manager.rpc('cron.add', cronParams);
}

