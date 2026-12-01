// info 运行实例标识：同一状态目录内每次进程启动都换一个实例 id 并递增重启次数
// info 界面据实例变化判定「宿主已重启」，从而丢弃旧数据并整页重拉

import { randomUUID } from 'node:crypto';
import type { SuperAgentDomainStore } from './domainStore';

/** 实例 id KV 键 */
export const RUN_INSTANCE_KEY = 'runtime.instance';

/** 重启次数 KV 键 */
export const RESTART_COUNT_KEY = 'runtime.restarts';

/** 运行实例快照 */
export interface RunInstance {
  /** 本次进程的实例 id */
  masterId: string;
  /** 同一状态目录内累计启动次数（首次为 1） */
  restarts: number;
}

/**
 * 读上一次记录的重启次数（不可解析时为 0）。
 * @param domain 领域存储
 * @returns 次数
 */
function readRestarts(domain: SuperAgentDomainStore): number {
  const raw = domain.getValue(RESTART_COUNT_KEY);
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/**
 * 开始新的运行实例：换实例 id 并递增重启次数。
 * 进程崩溃后重启同样会走到这里，故「重启次数」涵盖崩溃恢复。
 * @param domain 领域存储
 * @returns 本次实例快照
 */
export function beginRunInstance(domain: SuperAgentDomainStore): RunInstance {
  const instance: RunInstance = {
    masterId: randomUUID(),
    restarts: readRestarts(domain) + 1,
  };
  domain.setValue(RUN_INSTANCE_KEY, instance.masterId);
  domain.setValue(RESTART_COUNT_KEY, String(instance.restarts));
  return instance;
}

/**
 * 读当前实例快照（未启动过时返回空实例）。
 * @param domain 领域存储
 * @returns 实例快照
 */
export function readRunInstanceOf(domain: SuperAgentDomainStore): RunInstance {
  return {
    masterId: domain.getValue(RUN_INSTANCE_KEY) ?? '',
    restarts: readRestarts(domain),
  };
}
