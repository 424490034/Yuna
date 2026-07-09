import { normalizeCronDeliveryPatch, normalizeScheduleInput } from './normalize';

/**
 * 构建 Cron 任务更新补丁
 * 将前端格式的更新数据转换为 Gateway 格式
 * @param input 前端传入的更新数据
 * @returns 转换后的 Gateway 更新补丁
 */
export function buildCronUpdatePatch(input: Record<string, unknown>): Record<string, unknown> {
  const patch = { ...input };

  // schedule 支持纯 cron 字符串或结构化 CronSchedule（at/every/cron），统一归一化
  if ('schedule' in patch && patch.schedule !== undefined) {
    patch.schedule = normalizeScheduleInput(patch.schedule);
  }

  // 如果 message 是字符串，转换为 Gateway 的负载配置格式
  if (typeof patch.message === 'string') {
    patch.payload = { kind: 'agentTurn', message: patch.message };
    delete patch.message;
  }

  // 规范化投递配置
  if ('delivery' in patch) {
    patch.delivery = normalizeCronDeliveryPatch(patch.delivery);
  }

  // agentId 规范化：为空时默认 'main'
  if ('agentId' in patch) {
    const rawAgentId = patch.agentId;
    patch.agentId = typeof rawAgentId === 'string' && rawAgentId.trim()
      ? rawAgentId.trim()
      : 'main';
  }

  return patch;
}
