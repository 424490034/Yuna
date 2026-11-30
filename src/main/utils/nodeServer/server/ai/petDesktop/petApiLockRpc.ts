/**
 * petApiLockRpc — 对外 API 占用锁通道。
 *
 * 取锁/续期/释放与占用状态查询；取锁成功即叫醒宠物（联动演出期间独占实例），
 * 释放后恢复自动事件与物理行为。
 */
import type { LogicFuncProps } from '../../../router';
import { asNumber, asText } from '../../../../petDesktop/petApiGuard';
import {
  acquirePetLock,
  getPetLock,
  releasePetLock,
  type PetLockAcquireResult,
} from '../../../../petDesktop/petApiLock';
import {
  PET_LOCK_STATE_CHANNEL,
  requestPetApiReply,
  sendPetApiChannel,
} from '../../../../petDesktop/petApiEventBridge';
import { pushPetApiPetLeaf } from '../../../../petDesktop/petApiState';

/** 叫醒等待上限（纯渲染执行） */
const WAKE_TIMEOUT_MS = 3_000;

/** 推送锁状态到渲染层（自动事件让路判定用；锁释放/过期后由渲染层按回执自适应） */
const pushLockState = (petId: string, locked: boolean, expiresAt?: number): void => {
  sendPetApiChannel(PET_LOCK_STATE_CHANNEL, { petId, locked, ...(expiresAt ? { expiresAt } : {}) });
};

/** 请求体 */
interface PetApiLockBody {
  /** 操作（acquire=取锁/续期 / release=释放 / status=查询） */
  op?: string;
  /** 实例 id */
  petId?: string;
  /** 续期或释放用的锁 id */
  lockId?: string;
  /** 有效期（毫秒） */
  ttlMs?: number;
}

/** 响应体 */
export interface PetApiLockResponse {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 锁失效细分 */
  cause?: string;
  /** 锁 id */
  lockId?: string;
  /** 到期时间戳（毫秒） */
  expiresAt?: number;
  /** 是否已释放（release） */
  released?: boolean;
  /** 当前是否被占用（status） */
  locked?: boolean;
}

type PetApiLockProps = LogicFuncProps<unknown, PetApiLockBody>;

/** 取锁成功后的叫醒（取消睡姿，避免占用期间仍睡） */
const wakeAfterLock = async (petId: string): Promise<void> => {
  await requestPetApiReply({ petId, type: 'wake' }, WAKE_TIMEOUT_MS).catch(() => undefined);
};

/** /ai/petApi/lock 统一入口（按 op 分派） */
export default async (requestData: PetApiLockProps): Promise<PetApiLockResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 操作名（缺省 acquire） */
  const op = asText(body.op) || 'acquire';
  /** 目标实例 */
  const petId = asText(body.petId) || 'main';

  if (op === 'status') {
    /** 当前有效锁 */
    const current = getPetLock(petId);
    return {
      ok: true,
      locked: current !== null,
      ...(current ? { lockId: current.lockId, expiresAt: current.expiresAt } : {}),
    };
  }

  if (op === 'release') {
    // info 锁 id 必填：缺省不允许按当前锁释放，防止误清他人语义（幂等由 released 回执承载）
    const lockId = asText(body.lockId);
    if (!lockId) {
      return { ok: false, error: 'invalid-request' };
    }
    /** 释放结果 */
    const result = releasePetLock({ petId, lockId });
    if (!result.ok) {
      return { ok: false, error: result.error ?? 'invalid-pet-id' };
    }
    // info 仅真释放才清状态：幂等回执（released=false）不重复推送释放态
    if (result.released === true) {
      pushPetApiPetLeaf(petId, 'lock', null);
      pushLockState(petId, false);
    }
    return { ok: true, released: result.released === true };
  }

  if (op !== 'acquire') {
    return { ok: false, error: 'invalid-op' };
  }

  /** 取锁入参（ttlMs 夹取 1s-10min） */
  const ttlMs = Math.min(Math.max(asNumber(body.ttlMs, 60_000), 1_000), 600_000);
  const result: PetLockAcquireResult = acquirePetLock({
    petId,
    ...(asText(body.lockId) ? { lockId: asText(body.lockId) } : {}),
    ttlMs,
  });
  if (!result.ok) {
    return { ok: false, error: result.error, ...(result.cause ? { cause: result.cause } : {}) };
  }
  // info 取锁即叫醒：占用期间不允许睡着，联动演出需要宠物在场
  await wakeAfterLock(petId);
  // info 锁叶写入占用信息（外部驱动可经 state 长轮询感知）
  pushPetApiPetLeaf(petId, 'lock', { lockId: result.lockId, expiresAt: result.expiresAt });
  pushLockState(petId, true, result.expiresAt);
  return { ok: true, lockId: result.lockId, expiresAt: result.expiresAt };
};
