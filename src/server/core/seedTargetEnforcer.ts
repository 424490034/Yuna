import type { Aria2RpcClient } from './aria2RpcClient';
import type { Aria2TaskRaw } from './taskMapper';
import {
  evaluateSeedTarget,
  parseSeedTargetOptions,
  resolveSeedTargetAction,
  type SeedTarget,
  type SeedTargetReachedReason,
} from '../../main/utils/aria2/seedTarget';
import { logWarn } from '../logger';

/** 做种监控扫描字段 */
const ACTIVE_KEYS = [
  'gid',
  'status',
  'uploadLength',
  'completedLength',
  'seeder',
  'bittorrent',
  'infoHash',
];

/** 做种目标停止事件 */
export interface SeedTargetStopEvent {
  /** 任务 GID */
  gid: string;
  /** 停止原因 */
  reason: SeedTargetReachedReason;
  /** 达到目标时的分享率 */
  ratio: number | null;
  /** 已做种秒数 */
  seededSeconds: number;
}

/** 做种目标执行器依赖 */
export interface SeedTargetEnforcerDeps {
  /** aria2 RPC 客户端 */
  rpc: Aria2RpcClient;
  /** 全局默认做种目标 */
  getDefaultTarget: () => SeedTarget;
}

/** 做种目标执行器 */
export interface SeedTargetEnforcer {
  /** 扫描并停止达到目标的活动做种任务 */
  sweep: () => Promise<SeedTargetStopEvent[]>;
}

/**
 * 安全转换为非负数字
 * @param value 原始值
 * @returns 非负数字
 */
const toNumber = (value: string | undefined): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

/**
 * 判断活动任务是否为做种任务
 * @param task 原始任务
 * @returns 是否为做种任务
 */
const isSeedingTask = (task: Aria2TaskRaw): boolean =>
  task.status === 'active' &&
  task.seeder === 'true' &&
  (Boolean(task.bittorrent) || Boolean(task.infoHash));

/**
 * 创建做种目标执行器
 * @param deps 依赖
 * @returns 执行器
 */
export const createSeedTargetEnforcer = (
  deps: SeedTargetEnforcerDeps,
): SeedTargetEnforcer => {
  return {
    sweep: async () => {
      const active = await deps.rpc.tellActive(ACTIVE_KEYS);
      const events: SeedTargetStopEvent[] = [];
      for (const task of active) {
        const gid = task.gid ?? '';
        if (!gid || !isSeedingTask(task)) {
          continue;
        }
        let options: Record<string, string> | undefined;
        try {
          options = await deps.rpc.getOption(gid);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          logWarn(`做种目标选项读取失败，跳过 ${gid}：${message}`);
          continue;
        }
        const target = parseSeedTargetOptions(
          options,
          deps.getDefaultTarget(),
        );
        const evaluation = evaluateSeedTarget(
          {
            completedBytes: toNumber(task.completedLength),
            uploadedBytes: toNumber(task.uploadLength),
            seededSeconds: null,
          },
          target,
        );
        const action = resolveSeedTargetAction({
          reached: evaluation.reached,
          status: task.status ?? '',
          isSeeding: task.seeder === 'true',
        });
        if (action !== 'stop' || evaluation.reason === null) {
          continue;
        }
        await deps.rpc.forcePause(gid);
        events.push({
          gid,
          reason: evaluation.reason,
          ratio: evaluation.ratio,
          seededSeconds: 0,
        });
      }
      return events;
    },
  };
};
