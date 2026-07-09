import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getGatewayManager } from '../instance';
import { transformCronJob } from './utils';
import type { GatewayCronJob } from './types';
import { getOpenClawConfigDir } from '../../../../openclaw/utils/paths';

/**
 * 获取所有 Cron 任务列表
 * 调用 Gateway RPC 接口获取任务列表，并转换为前端友好格式
 * 包含超时控制、磁盘回退、delivery/agentId 自动修复
 * @returns 转换后的 Cron 任务数组
 */
export default async function () {
  // 获取 Gateway 管理器实例
  const manager = getGatewayManager();

  let jobs: GatewayCronJob[] = [];
  let usedFallback = false;

  try {
    // 使用 8s 超时，避免 Gateway 繁忙时长时间阻塞
    const result = await manager.rpc('cron.list', { includeDisabled: true }, 8000);
    const data = result as { jobs?: GatewayCronJob[] };
    jobs = data?.jobs ?? [];
  } catch {
    // 回退：Gateway RPC 失败或超时时，直接从磁盘读取 cron.json
    try {
      const cronJsonPath = join(getOpenClawConfigDir(), 'cron', 'cron.json');
      const raw = await readFile(cronJsonPath, 'utf-8');
      const parsed = JSON.parse(raw);
      const fileJobs = Array.isArray(parsed) ? parsed : (parsed?.jobs ?? []);
      jobs = fileJobs as GatewayCronJob[];
      usedFallback = true;
    } catch {
      // 回退数据也不可用，返回空列表
    }
  }

  // 非回退模式下，执行自动修复
  if (!usedFallback && jobs.length > 0) {
    // 修复 1：delivery.channel 缺失 → 将 announce 模式改为 none
    const jobsToRepairDelivery = jobs.filter((job) => {
      const isIsolatedAgent =
        (job.sessionTarget === 'isolated' || !job.sessionTarget) &&
        job.payload?.kind === 'agentTurn';
      return (
        isIsolatedAgent &&
        job.delivery?.mode === 'announce' &&
        !job.delivery?.channel
      );
    });

    if (jobsToRepairDelivery.length > 0) {
      console.debug(
        `[cron repair] Found ${jobsToRepairDelivery.length} job(s) with broken delivery, auto-repairing to mode=none`,
      );
      void (async () => {
        for (const job of jobsToRepairDelivery) {
          try {
            await manager.rpc('cron.update', {
              id: job.id,
              patch: { delivery: { mode: 'none' } },
            });
          } catch {
            // 忽略单任务修复失败
          }
        }
      })();
      // 乐观修正响应数据
      for (const job of jobsToRepairDelivery) {
        job.delivery = { mode: 'none' };
        if (job.state?.lastError?.includes('Channel is required')) {
          job.state.lastError = undefined;
          job.state.lastStatus = 'ok';
        }
      }
    }

    // 修复 2：agentId 缺失 → 默认设为 'main'
    const jobsToRepairAgent = jobs.filter((job) => {
      const jobAgentId = (job as unknown as { agentId?: string }).agentId;
      return (
        (job.sessionTarget === 'isolated' || !job.sessionTarget) &&
        job.payload?.kind === 'agentTurn' &&
        jobAgentId === undefined
      );
    });

    if (jobsToRepairAgent.length > 0) {
      console.debug(
        `[cron repair] Found ${jobsToRepairAgent.length} job(s) with missing agentId, auto-repairing to main`,
      );
      void (async () => {
        for (const job of jobsToRepairAgent) {
          try {
            await manager.rpc('cron.update', {
              id: job.id,
              patch: { agentId: 'main' },
            });
          } catch {
            // 忽略单任务修复失败
          }
        }
      })();
      // 乐观修正响应数据
      for (const job of jobsToRepairAgent) {
        (job as unknown as { agentId: string }).agentId = 'main';
      }
    }
  }

  // 使用 transformCronJob 转换每个任务并返回
  return jobs.map((job) => ({
    ...transformCronJob(job),
    ...(usedFallback ? { _fromFallback: true } : {}),
  }));
}


