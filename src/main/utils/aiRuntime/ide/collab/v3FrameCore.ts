/**
 * v3 写令牌与追问帧的构造、能力门槛与状态机。
 * 令牌只在内存比较，本模块不写日志、不做持久化，也不把令牌拼入任何错误文案。
 */
import {
  collabFail,
  collabOk,
  type CollabFollowUpFrame,
  type CollabFrame,
  type CollabResult,
  type CollabV3Frame,
  type CollabWriteTokenFrame,
} from './types';
import {
  COLLAB_PROTOCOL_VERSION_V3,
  isCapabilityEnabled,
  isV3ProtocolVersion,
  type CollabNegotiatedProtocol,
  type CollabProtocolCapability,
} from './protocolVersionCore';

/** 追问默认存活时长（5 分钟） */
export const COLLAB_FOLLOW_UP_DEFAULT_TTL_MS = 5 * 60 * 1000;

/** 追问去重表上限（超出后先清理过期项，再拒绝新项） */
export const COLLAB_MAX_TRACKED_FOLLOW_UPS = 1024;

/** v3 专属帧类型 */
export type CollabV3FrameType = 'write-token' | 'follow-up';

/** 判断帧类型是否为 v3 专属 */
export function isV3OnlyFrameType(tag: unknown): tag is CollabV3FrameType {
  return tag === 'write-token' || tag === 'follow-up';
}

/** 判断完整帧是否为 v3 专属帧 */
export function isCollabV3Frame(frame: CollabFrame): frame is CollabV3Frame {
  return isV3OnlyFrameType(frame.t);
}

/** 映射 v3 帧类型到协商能力标识 */
export function capabilityForV3Frame(tag: CollabV3FrameType): CollabProtocolCapability {
  return tag === 'write-token' ? 'writeToken' : 'followUp';
}

/**
 * 判断当前协商结果是否允许收发挥定 v3 帧。
 * 未协商（或降级到 v1）与能力未启用两种情况都拒绝，错误文案不含任何令牌。
 */
export function checkV3FrameAllowed(
  negotiated: CollabNegotiatedProtocol | null,
  tag: CollabV3FrameType,
): CollabResult<true> {
  if (!negotiated) {
    return collabFail('unsupported-version', '尚未完成 v3 协商，拒绝 v3 专属帧');
  }
  if (!isV3ProtocolVersion(negotiated.version)) {
    return collabFail('unsupported-version', `协商版本 ${negotiated.version} 不支持 v3 专属帧`);
  }
  const capability = capabilityForV3Frame(tag);
  if (!isCapabilityEnabled(negotiated, capability)) {
    return collabFail('forbidden', `未协商启用 ${capability} 能力`);
  }
  return collabOk(true);
}

/** 构造写令牌帧 */
export function buildWriteTokenFrame(input: {
  /** 会话标识 */
  sessionId: string;
  /** 帧序号 */
  seq: number;
  /** 写令牌 */
  token: string;
}): CollabWriteTokenFrame {
  return { v: COLLAB_PROTOCOL_VERSION_V3, sessionId: input.sessionId, seq: input.seq, t: 'write-token', token: input.token };
}

/** 构造追问帧；缺省过期时间按创建时间加默认存活时长 */
export function buildFollowUpFrame(input: {
  /** 会话标识 */
  sessionId: string;
  /** 帧序号 */
  seq: number;
  /** 追问唯一标识 */
  followUpId: string;
  /** 追问内容 */
  text: string;
  /** 创建时间（缺省取当前时间） */
  createdAt?: number;
  /** 过期时间（缺省按默认存活时长推导） */
  expiresAt?: number;
}): CollabFollowUpFrame {
  const createdAt = input.createdAt ?? Date.now();
  const expiresAt = input.expiresAt ?? createdAt + COLLAB_FOLLOW_UP_DEFAULT_TTL_MS;
  return {
    v: COLLAB_PROTOCOL_VERSION_V3,
    sessionId: input.sessionId,
    seq: input.seq,
    t: 'follow-up',
    followUpId: input.followUpId,
    text: input.text,
    createdAt,
    expiresAt,
  };
}

/** v3 帧状态机选项 */
export interface CollabV3FrameStateOptions {
  /** 时间基准（测试注入） */
  now?: () => number;
  /** 追问去重表上限 */
  maxTrackedFollowUps?: number;
}

/** v3 帧状态机：写权限授予与追问去重/过期判定 */
export class CollabV3FrameState {
  private readonly now: () => number;
  private readonly maxTrackedFollowUps: number;
  private readonly followUps = new Map<string, number>();
  private writeAuthorized = false;

  constructor(options?: CollabV3FrameStateOptions) {
    this.now = options?.now ?? (() => Date.now());
    this.maxTrackedFollowUps = options?.maxTrackedFollowUps ?? COLLAB_MAX_TRACKED_FOLLOW_UPS;
  }

  /** 是否已通过写令牌校验获得写权限 */
  get writeAccessGranted(): boolean {
    return this.writeAuthorized;
  }

  /** 校验写令牌；只与内存中的期望值比较，错误文案不回显令牌 */
  acceptWriteToken(frame: CollabWriteTokenFrame, expectedToken?: string): CollabResult<true> {
    if (!expectedToken) {
      return collabFail('forbidden', '未配置写令牌，拒绝写令牌帧');
    }
    if (!constantTimeEquals(frame.token, expectedToken)) {
      return collabFail('forbidden', '写令牌校验失败');
    }
    this.writeAuthorized = true;
    return collabOk(true);
  }

  /** 校验并登记追问；重复或过期一律拒绝 */
  acceptFollowUp(frame: CollabFollowUpFrame): CollabResult<CollabFollowUpFrame> {
    const now = this.now();
    if (frame.expiresAt !== 0 && frame.expiresAt <= now) {
      return collabFail('forbidden', 'follow-up 帧已过期');
    }
    if (this.followUps.has(frame.followUpId)) {
      return collabFail('invalid-field', '重复的 follow-up 帧');
    }
    this.prune(now);
    if (this.followUps.size >= this.maxTrackedFollowUps) {
      return collabFail('queue-overflow', 'follow-up 去重表已满');
    }
    this.followUps.set(frame.followUpId, frame.expiresAt === 0 ? Number.POSITIVE_INFINITY : frame.expiresAt);
    return collabOk(frame);
  }

  /** 查询某追问标识是否已登记且未过期 */
  hasFollowUp(followUpId: string): boolean {
    const expiresAt = this.followUps.get(followUpId);
    if (expiresAt === undefined) {
      return false;
    }
    if (expiresAt <= this.now()) {
      this.followUps.delete(followUpId);
      return false;
    }
    return true;
  }

  /** 撤销已登记的追问（发送失败时回滚） */
  forgetFollowUp(followUpId: string): void {
    this.followUps.delete(followUpId);
  }

  /** 清空状态（重新绑定房间或新会话时调用） */
  reset(): void {
    this.followUps.clear();
    this.writeAuthorized = false;
  }

  /** 清理过期追问，为去重表腾出空间 */
  private prune(now: number): void {
    for (const [followUpId, expiresAt] of this.followUps) {
      if (expiresAt <= now) {
        this.followUps.delete(followUpId);
      }
    }
  }
}

/** 定长常量时间比较，长度不同直接判否 */
function constantTimeEquals(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false;
  }
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}
