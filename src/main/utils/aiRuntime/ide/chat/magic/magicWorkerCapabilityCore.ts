/**
 * magicWorkerCapabilityCore — 探测 worker 是否具备原生 magic 能力。
 *
 * 原生 magic 需要原生引擎 19.1 及以上 worker；当前固定 18.20.2 时明确回退本地完成器，
 * 把原因交给调用方写入结果详情，避免静默降级。
 */

/** 原生 magic 最低引擎版本 */
export const NATIVE_MAGIC_MIN_VERSION = '19.1.0';

/** worker 原生 magic 能力结论 */
export type MagicWorkerCapability =
  | { mode: 'native' }
  | { mode: 'local'; reason: string };

/** 能力探测入参 */
export interface MagicWorkerCapabilityInput {
  /** worker 引擎版本 */
  engineVersion?: string;
  /** 版本探测失败原因 */
  probeError?: string;
  /** 是否提供原生执行入口 */
  nativeRunnerAvailable: boolean;
}

/** 解析版本号（支持 v 前缀与后缀；不可解析返回 null） */
function parseVersion(value: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(value.trim());
  if (!match) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** 比较两个版本号（左小右大返回 -1，相等 0，左大右大返回 1） */
function compareVersion(left: [number, number, number], right: [number, number, number]): number {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] < right[index] ? -1 : 1;
    }
  }
  return 0;
}

/**
 * 判定是否走 worker 原生 magic。
 * @param input 探测入参
 * @returns 原生或本地回退结论（本地必须带明确原因）
 */
export function resolveMagicWorkerCapability(
  input: MagicWorkerCapabilityInput,
): MagicWorkerCapability {
  if (input.probeError !== undefined && input.probeError.trim() !== '') {
    return {
      mode: 'local',
      reason: `IDE worker 不可用（${input.probeError.trim()}），已回退本地 magic 完成器。`,
    };
  }
  if (input.engineVersion === undefined || input.engineVersion.trim() === '') {
    return { mode: 'local', reason: 'IDE worker 未报告引擎版本，已回退本地 magic 完成器。' };
  }
  const actual = parseVersion(input.engineVersion);
  const minimum = parseVersion(NATIVE_MAGIC_MIN_VERSION);
  if (actual === null || minimum === null) {
    return {
      mode: 'local',
      reason: `无法解析 IDE worker 版本 ${input.engineVersion}，已回退本地 magic 完成器。`,
    };
  }
  if (compareVersion(actual, minimum) < 0) {
    return {
      mode: 'local',
      reason: `IDE worker ${input.engineVersion} 不支持原生 magic（需 >= ${NATIVE_MAGIC_MIN_VERSION}），已回退本地 magic 完成器。`,
    };
  }
  if (!input.nativeRunnerAvailable) {
    return { mode: 'local', reason: 'IDE worker 未提供原生 magic 执行入口，已回退本地 magic 完成器。' };
  }
  return { mode: 'native' };
}
