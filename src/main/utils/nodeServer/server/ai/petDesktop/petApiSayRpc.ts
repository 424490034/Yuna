/**
 * petApiSay — 对外 API 说话通道：whisper（生成）/ broadcast（固定文本，需锁）/ bubble-clear（需锁）。
 *
 * 执行落在渲染层（气泡与 LLM 通道均在桌宠窗内），主进程经事件桥推送并等待回执；
 * broadcast / bubble-clear 受占用锁约束，无锁或锁失效显式拒绝。
 */
import type { LogicFuncProps } from '../../../router';
import { getPetLock } from '../../../../petDesktop/petApiLock';
import { emitPetApiEvent, requestPetApiReply } from '../../../../petDesktop/petApiEventBridge';

/** 生成碎碎念的等待上限（LLM 轮次可能较慢） */
const WHISPER_TIMEOUT_MS = 20_000;
/** 固定文本投喂的等待上限（纯渲染操作） */
const BROADCAST_TIMEOUT_MS = 3_000;

/** 说话通道请求体 */
interface PetApiSayBody {
  /** 动作（whisper/broadcast/bubble-clear） */
  action?: string;
  /** 实例 id */
  petId?: string;
  /** 锁 id（broadcast/bubble-clear 必填） */
  lockId?: string;
  /** 固定文本（broadcast） */
  text?: string;
  /** 配图名（可选） */
  image?: string;
  /** 气泡时长（毫秒，可选） */
  durationMs?: number;
  /** 联动动画名（可选） */
  anim?: string;
  /** 是否念出（可选，缺省不念） */
  speak?: boolean;
}

/** 说话通道响应体 */
export interface PetApiSayResponse {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 锁失效原因 */
  cause?: string;
  /** 生成的正文（whisper/broadcast） */
  text?: string;
  /** 配图名 */
  image?: string;
}

type PetApiSayProps = LogicFuncProps<unknown, PetApiSayBody>;

/** 收窄非空字符串 */
const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** 校验锁归属（返回 null 表示通过，否则返回失败响应） */
const checkLock = (petId: string, lockId: string): PetApiSayResponse | null => {
  if (!lockId) {
    return { ok: false, error: 'lock-required' };
  }
  /** 当前有效锁 */
  const current = getPetLock(petId);
  if (!current) {
    return { ok: false, error: 'lock-lost', cause: 'missing' };
  }
  if (current.lockId !== lockId) {
    return { ok: false, error: 'lock-lost', cause: 'owned-by-other' };
  }
  return null;
};

/** /ai/petApi/say 入口（按 action 分派） */
export default async (requestData: PetApiSayProps): Promise<PetApiSayResponse> => {
  const body = requestData.requestBody?.body ?? {};
  /** 动作名 */
  const action = asText(body.action);
  /** 目标实例 */
  const petId = asText(body.petId) || 'main';

  if (action === 'whisper') {
    /** 渲染层生成一句 */
    const reply = await requestPetApiReply({ petId, type: 'whisper' }, WHISPER_TIMEOUT_MS);
    if (!reply.ok) {
      return { ok: false, error: reply.error ?? 'whisper-failed' };
    }
    return {
      ok: true,
      text: typeof reply.text === 'string' ? reply.text : '',
      ...(typeof reply.image === 'string' && reply.image ? { image: reply.image } : {}),
    };
  }

  if (action === 'broadcast') {
    /** 锁门禁 */
    const lockFailure = checkLock(petId, asText(body.lockId));
    if (lockFailure) {
      return lockFailure;
    }
    /** 固定文本（空文本拒绝） */
    const text = asText(body.text);
    if (!text) {
      return { ok: false, error: 'invalid-text' };
    }
    /** 渲染层投喂 */
    const reply = await requestPetApiReply(
      {
        petId,
        type: 'say',
        text,
        ...(asText(body.image) ? { image: asText(body.image) } : {}),
        ...(typeof body.durationMs === 'number' ? { durationMs: body.durationMs } : {}),
        ...(asText(body.anim) ? { anim: asText(body.anim) } : {}),
        speak: body.speak === true,
      },
      BROADCAST_TIMEOUT_MS,
    );
    if (!reply.ok) {
      return { ok: false, error: reply.error ?? 'broadcast-failed' };
    }
    return { ok: true, text };
  }

  if (action === 'bubble-clear') {
    /** 锁门禁 */
    const lockFailure = checkLock(petId, asText(body.lockId));
    if (lockFailure) {
      return lockFailure;
    }
    /** 单向清理（不等待回执，清理是幂等的） */
    emitPetApiEvent({ petId, type: 'bubble-clear' });
    return { ok: true };
  }

  return { ok: false, error: 'invalid-action' };
};
