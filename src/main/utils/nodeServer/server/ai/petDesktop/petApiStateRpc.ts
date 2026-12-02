/**
 * petApiState — 桌宠对外 API 状态长轮询入口（POST `/ai/petApi/state`）。
 *
 * 请求体带 since 计数器与超时：无变化挂起到超时，任一叶变化立即返回；
 * 未提供 since 视为首拉（调用方只记基线不渲染）。
 */
import type { LogicFuncProps } from '../../../router';
import {
  waitPetApiStateSince,
  type PetApiSince,
  type PetApiStateResult,
} from '../../../../petDesktop/petApiState';

/** 长轮询超时上限（毫秒；对外契约 ≤10 秒） */
export const PET_API_STATE_MAX_TIMEOUT_MS = 10_000;

/** 默认超时（毫秒） */
export const PET_API_STATE_DEFAULT_TIMEOUT_MS = 8_000;

/** 请求体形状 */
interface PetApiStateBody {
  /** 基线计数（缺省=首拉） */
  sinceCounters?: PetApiSince;
  /** 挂起超时（毫秒，1..10000） */
  timeoutMs?: number;
}

/** 响应体 */
export interface PetApiStateResponse extends PetApiStateResult {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 实际等待上限（毫秒，便于调用方校准） */
  timeoutMs?: number;
}

type PetApiStateProps = LogicFuncProps<unknown, PetApiStateBody>;

/** 收窄 since 结构（非对象视为未提供） */
const readSince = (raw: unknown): PetApiSince | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  /** 原始记录 */
  const record = raw as Record<string, unknown>;
  /** 区块计数（仅保留数字） */
  const sections: PetApiSince['sections'] = {};
  /** 实例叶计数 */
  const pets: PetApiSince['pets'] = {};
  if (record.sections && typeof record.sections === 'object') {
    for (const [key, value] of Object.entries(record.sections as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        sections[key as keyof PetApiSince['sections']] = value;
      }
    }
  }
  if (record.pets && typeof record.pets === 'object') {
    for (const [petId, leafMap] of Object.entries(record.pets as Record<string, unknown>)) {
      if (!leafMap || typeof leafMap !== 'object') {
        continue;
      }
      /** 单实例叶计数 */
      const leaves: Record<string, number> = {};
      for (const [leafKey, value] of Object.entries(leafMap as Record<string, unknown>)) {
        if (typeof value === 'number' && Number.isFinite(value)) {
          leaves[leafKey] = value;
        }
      }
      pets[petId] = leaves as PetApiSince['pets'][string];
    }
  }
  return { sections, pets };
};

/** 夹取超时到 1..10000 毫秒（非法值回落默认） */
const resolveTimeout = (raw: unknown): number | null => {
  if (raw === undefined) {
    return PET_API_STATE_DEFAULT_TIMEOUT_MS;
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return null;
  }
  /** 取整后的超时 */
  const value = Math.trunc(raw);
  if (value < 1 || value > PET_API_STATE_MAX_TIMEOUT_MS) {
    return null;
  }
  return value;
};

/** /ai/petApi/state 入口 */
export default async (requestData: PetApiStateProps): Promise<PetApiStateResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 超时（越界显式拒绝，避免长挂起占用连接） */
  const timeoutMs = resolveTimeout(body.timeoutMs);
  if (timeoutMs === null) {
    return { ok: false, error: 'invalid-timeout', initial: false, state: { sections: {} as never, pets: {} } };
  }
  /** 长轮询结果 */
  const result = await waitPetApiStateSince(readSince(body.sinceCounters), timeoutMs);
  return { ok: true, ...result, timeoutMs };
};
