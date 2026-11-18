// info 语音讨论会话指令端点（/ai/discussion/session，POST）
// info 本任务仅骨架：内存记录会话状态并响应指令，会话核心（ASR/LLM/TTS）由后续任务接入
import type { DiscussionDepth, DiscussionPhase } from '../../../../../../shared/ide/discussionSettings';
import type { LogicFuncProps } from '../../../router';

/** 会话指令请求 */
export interface DiscussionSessionRequest {
  /** 指令：start 开新会话 / end 结束并收敛 / depth 切深度 / setMuted 麦克风静音 */
  action: 'start' | 'end' | 'depth' | 'setMuted';
  /** 深度（action=depth 时必填） */
  depth?: DiscussionDepth;
  /** 静音（action=setMuted 时必填） */
  muted?: boolean;
  /** 会话 id（end/depth/setMuted 时必填） */
  sessionId?: string;
}

/** 会话指令响应 */
export interface DiscussionSessionResponse {
  /** 是否成功 */
  ok: true;
  /** 会话 id */
  sessionId: string;
  /** 指令后阶段 */
  phase: DiscussionPhase;
}

/** 内存会话骨架记录（真实快照结构由会话核心任务扩展） */
export interface DiscussionSessionRecord {
  /** 会话 id */
  sessionId: string;
  /** 当前阶段 */
  phase: DiscussionPhase;
  /** 讨论深度 */
  depth: DiscussionDepth;
  /** 麦克风静音 */
  muted: boolean;
  /** 创建时间戳 */
  createdAt: number;
}

// info 会话指令请求 props（nodeServer POST handler 标准形状）
type DiscussionSessionProps = LogicFuncProps<DiscussionSessionResponse, DiscussionSessionRequest>;

// info 模块级会话表（sessionId → 记录；进程内存态，进程退出即失）
const sessionMap = new Map<string, DiscussionSessionRecord>();

/** 生成会话 id（disc-<时间戳>-<随机串>） */
function generateSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `disc-${Date.now()}-${rand}`;
}

/** 校验必填参数：sessionId 存在且会话在表中，否则抛错（nodeServer 统一错误包装） */
function requireSession(sessionId: string | undefined): DiscussionSessionRecord {
  if (!sessionId) {
    throw new Error('缺少 sessionId');
  }
  const record = sessionMap.get(sessionId);
  if (!record) {
    throw new Error(`会话不存在: ${sessionId}`);
  }
  return record;
}

// info 会话指令 handler：按 action 分派 start/end/depth/setMuted，返回体经 nodeServer 统一 json 包装
async function discussionSessionHandler(
  requestData: DiscussionSessionProps,
): Promise<DiscussionSessionResponse> {
  const { action, depth, muted, sessionId } = requestData.requestBody.body;

  switch (action) {
    // info 开新会话：生成 id，phase 初始 listening
    case 'start': {
      const record: DiscussionSessionRecord = {
        sessionId: generateSessionId(),
        phase: 'listening',
        depth: 1,
        muted: false,
        createdAt: Date.now(),
      };
      sessionMap.set(record.sessionId, record);
      return { ok: true, sessionId: record.sessionId, phase: record.phase };
    }

    // info 结束会话：标记 converging（真实收敛流程由后续任务接入）
    case 'end': {
      const record = requireSession(sessionId);
      record.phase = 'converging';
      return { ok: true, sessionId: record.sessionId, phase: record.phase };
    }

    // info 切换讨论深度
    case 'depth': {
      const record = requireSession(sessionId);
      if (!depth) {
        throw new Error('depth 指令缺少 depth 参数');
      }
      record.depth = depth;
      return { ok: true, sessionId: record.sessionId, phase: record.phase };
    }

    // info 麦克风静音开关
    case 'setMuted': {
      const record = requireSession(sessionId);
      if (typeof muted !== 'boolean') {
        throw new Error('setMuted 指令缺少 muted 参数');
      }
      record.muted = muted;
      return { ok: true, sessionId: record.sessionId, phase: record.phase };
    }

    // info 未知指令统一抛错
    default:
      throw new Error(`未知会话指令: ${String(action)}`);
  }
}

export default discussionSessionHandler;

// info 读取会话记录（仅测试诊断使用）
export function getSessionForTest(sessionId: string): DiscussionSessionRecord | undefined {
  return sessionMap.get(sessionId);
}

// info 清空会话表（仅测试隔离使用）
export function resetForTest(): void {
  sessionMap.clear();
}
