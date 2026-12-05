/**
 * relay host 侧 v3 写权限与追问状态：按 guest 隔离，仅存活于内存。
 * 写令牌只在内存比较，不写日志、不落盘，也不会出现在任何返回文案中。
 */
import {
  collabFail,
  type CollabFollowUpFrame,
  type CollabResult,
  type CollabWriteTokenFrame,
} from './types';
import { COLLAB_MAX_TRACKED_FOLLOW_UPS, CollabV3FrameState } from './v3FrameCore';

/** host v3 状态选项 */
export interface CollabRelayHostV3Options {
  /** 时间基准（测试注入） */
  now?: () => number;
  /** 单个 guest 的追问去重表上限 */
  maxTrackedFollowUps?: number;
}

/** 写令牌校验入参 */
export interface CollabHostWriteTokenInput {
  /** 出示令牌的 guest 标识 */
  guestId: string;
  /** 写令牌帧 */
  frame: CollabWriteTokenFrame;
  /** 期望写令牌（仅内存持有） */
  expectedToken?: string;
}

/** 追问校验入参 */
export interface CollabHostFollowUpInput {
  /** 发送追问的 guest 标识 */
  guestId: string;
  /** 追问帧 */
  frame: CollabFollowUpFrame;
}

/**
 * host 业务侧 v3 状态机：每个 guest 独立维护写权限与追问去重。
 * 未获得写权限的 guest 一律拒绝 follow-up，避免只读成员绕过写令牌。
 */
export class CollabRelayHostV3Core {
  private readonly now: () => number;
  private readonly maxTrackedFollowUps: number;
  private readonly guests = new Map<string, CollabV3FrameState>();

  constructor(options?: CollabRelayHostV3Options) {
    this.now = options?.now ?? (() => Date.now());
    this.maxTrackedFollowUps = options?.maxTrackedFollowUps ?? COLLAB_MAX_TRACKED_FOLLOW_UPS;
  }

  /** 判断 guest 是否已通过写令牌校验 */
  hasWriteAccess(guestId: string): boolean {
    return this.guests.get(guestId)?.writeAccessGranted ?? false;
  }

  /** 校验并授予写权限；错误文案不回显任何令牌 */
  acceptWriteToken(input: CollabHostWriteTokenInput): CollabResult<true> {
    const state = this.stateFor(input.guestId);
    return state.acceptWriteToken(input.frame, input.expectedToken);
  }

  /** 校验追问：必须已有写权限，再按去重/过期规则登记 */
  acceptFollowUp(input: CollabHostFollowUpInput): CollabResult<CollabFollowUpFrame> {
    const state = this.stateFor(input.guestId);
    if (!state.writeAccessGranted) {
      return collabFail('forbidden', 'guest 未获得写权限，拒绝 follow-up 帧');
    }
    return state.acceptFollowUp(input.frame);
  }

  /** 回滚已登记的追问（投递失败时允许重试同一标识） */
  releaseFollowUp(guestId: string, followUpId: string): void {
    this.guests.get(guestId)?.forgetFollowUp(followUpId);
  }

  /** 清理单个 guest 状态（对端离开时调用） */
  resetGuest(guestId: string): void {
    this.guests.delete(guestId);
  }

  /** 清空全部状态（房间结束或重新绑定时调用） */
  reset(): void {
    this.guests.clear();
  }

  /** 惰性创建 guest 状态 */
  private stateFor(guestId: string): CollabV3FrameState {
    let state = this.guests.get(guestId);
    if (!state) {
      state = new CollabV3FrameState({
        now: this.now,
        maxTrackedFollowUps: this.maxTrackedFollowUps,
      });
      this.guests.set(guestId, state);
    }
    return state;
  }
}
