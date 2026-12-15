// info 语音讨论会话指令端点（/ai/discussion/session，POST）：转发 discussionSessionCore 单例
// info 八 action（start/end/depth/setMuted/setModerator/confirmPending/resume/attach）；除 resume/attach 外统一回最新快照（渲染层一次拿到全量）
import type { DiscussionDepth, DiscussionSnapshot } from '../../../../../../shared/ide/discussionSettings';
import type { LogicFuncProps } from '../../../router';
import { discussionSessionCore } from './discussionSessionCore';

/** 会话指令请求 */
export interface DiscussionSessionRequest {
  /** 指令：start 开新会话 / end 结束并收敛 / finish 结束但不生成卡片 / depth 切深度 / setMuted 麦克风静音 / setModerator 主持人模式开关 / setInterrupt 发言即打断开关 / confirmPending 确认根问题变更 / resume 恢复活跃会话 / attach 上行文本附件 */
  action: 'start' | 'end' | 'finish' | 'cancel' | 'remove' | 'depth' | 'setMuted' | 'setModerator' | 'setInterrupt' | 'confirmPending' | 'resume' | 'attach';
  /** 发起窗口 id（start 必填：主进程据此派发主对话线程 chat:send） */
  yunaWinId?: string;
  /** 会话 id（end/depth/setMuted/confirmPending/attach 必填） */
  sessionId?: string;
  /** 深度（depth 必填） */
  depth?: DiscussionDepth;
  /** 静音（setMuted 必填） */
  muted?: boolean;
  /** 主持人模式开关（setModerator 必填；下一轮起生效，不影响在途回合） */
  moderatorOn?: boolean;
  /** 发言即打断开关（setInterrupt 必填；关闭后 VAD 不打断当前播报） */
  interruptOn?: boolean;
  /** 变更 id（confirmPending 必填） */
  changeId?: string;
  /** 接受与否（confirmPending 必填） */
  accept?: boolean;
  /** 附件文件名（attach 必填） */
  name?: string;
  /** 附件文本内容（attach 必填） */
  content?: string;
}

/** 会话指令响应（resume 无活跃会话时 sessionId 空串 + snapshot null） */
export interface DiscussionSessionResponse {
  /** 是否成功 */
  ok: true;
  /** 会话 id */
  sessionId: string;
  /** 指令后最新快照 */
  snapshot: DiscussionSnapshot | null;
}

// info 会话指令请求 props（nodeServer POST handler 标准形状）
type DiscussionSessionProps = LogicFuncProps<DiscussionSessionResponse, DiscussionSessionRequest>;

/** 校验必填字符串参数：缺失即抛错（nodeServer 统一错误包装） */
function requireParam(value: string | boolean | undefined, name: string): void {
  if (value === undefined || value === '') {
    throw new Error(`${name} 指令缺少 ${name} 参数`);
  }
}

// info 会话指令 handler：按 action 分派到核心对应 API，统一回快照
async function discussionSessionHandler(
  requestData: DiscussionSessionProps,
): Promise<DiscussionSessionResponse> {
  const { action, sessionId, depth, muted, moderatorOn, interruptOn, changeId, accept, name, content, yunaWinId } = requestData.requestBody.body;

  // info resume：缺省为恢复查询（回最近可恢复会话快照，brief-ready 不变相）；带 sessionId 为继续讨论（I3：brief-ready 会话回 listening，历史与 brief 保留）
  if (action === 'resume') {
    if (sessionId) {
      discussionSessionCore.resumeSession(sessionId);
      return { ok: true, sessionId, snapshot: discussionSessionCore.getSnapshot(sessionId) };
    }
    const snapshot = discussionSessionCore.getLatestActiveSnapshot();
    return { ok: true, sessionId: snapshot?.sessionId ?? '', snapshot };
  }

  switch (action) {
    // info 开新会话：核心生成 id 并广播 listening（yunaWinId 透传给线程桥 chat:send 归属）
    case 'start': {
      const { sessionId: id } = discussionSessionCore.start(yunaWinId);
      return { ok: true, sessionId: id, snapshot: discussionSessionCore.getSnapshot(id) };
    }

    // info 结束并收敛：handleAction('end') 已封装收敛启动（同步前缀置 converging）
    case 'end': {
      requireParam(sessionId, 'sessionId');
      const { phase } = discussionSessionCore.handleAction('end', { sessionId });
      return { ok: true, sessionId, snapshot: { ...discussionSessionCore.getSnapshot(sessionId!), phase } };
    }

    // info 取消讨论（X 右上角关闭）：中止会话不收敛不落盘（逻辑在动作层 cancelSession）；会话已移出表故无快照
    case 'cancel': {
      requireParam(sessionId, 'sessionId');
      discussionSessionCore.handleAction('cancel', { sessionId });
      return { ok: true, sessionId, snapshot: null };
    }

    // info 结束但不生成卡片：与取消同路清场，不收敛不落盘
    case 'finish': {
      requireParam(sessionId, 'sessionId');
      discussionSessionCore.handleAction('finish', { sessionId });
      return { ok: true, sessionId, snapshot: null };
    }

    // info 彻底移除讨论：删除会话 + 检查点文件（卡片移除入口；失败抛错供渲染层保留卡片重试）
    case 'remove': {
      requireParam(sessionId, 'sessionId');
      await discussionSessionCore.removeSession(sessionId!);
      return { ok: true, sessionId, snapshot: null };
    }

    // info 切讨论深度
    case 'depth': {
      requireParam(sessionId, 'sessionId');
      if (!depth) {
        throw new Error('depth 指令缺少 depth 参数');
      }
      discussionSessionCore.handleAction('depth', { sessionId, depth });
      return { ok: true, sessionId, snapshot: discussionSessionCore.getSnapshot(sessionId!) };
    }

    // info 麦克风静音开关
    case 'setMuted': {
      requireParam(sessionId, 'sessionId');
      if (typeof muted !== 'boolean') {
        throw new Error('setMuted 指令缺少 muted 参数');
      }
      discussionSessionCore.handleAction('setMuted', { sessionId, muted });
      return { ok: true, sessionId, snapshot: discussionSessionCore.getSnapshot(sessionId!) };
    }

    // info 主持人模式开关（下一轮起生效，不影响在途回合）
    case 'setModerator': {
      requireParam(sessionId, 'sessionId');
      if (typeof moderatorOn !== 'boolean') {
        throw new Error('setModerator 指令缺少 moderatorOn 参数');
      }
      discussionSessionCore.handleAction('setModerator', { sessionId, moderatorOn });
      return { ok: true, sessionId, snapshot: discussionSessionCore.getSnapshot(sessionId!) };
    }

    // info 发言即打断开关（关闭后 VAD 不打断当前播报）
    case 'setInterrupt': {
      requireParam(sessionId, 'sessionId');
      if (typeof interruptOn !== 'boolean') {
        throw new Error('setInterrupt 指令缺少 interruptOn 参数');
      }
      discussionSessionCore.handleAction('setInterrupt', { sessionId, interruptOn });
      return { ok: true, sessionId, snapshot: discussionSessionCore.getSnapshot(sessionId!) };
    }

    // info 确认根问题变更（changeId/accept 缺失抛错）
    case 'confirmPending': {
      requireParam(sessionId, 'sessionId');
      requireParam(changeId, 'changeId');
      if (typeof accept !== 'boolean') {
        throw new Error('confirmPending 指令缺少 accept 参数');
      }
      discussionSessionCore.confirmPending(sessionId!, changeId!, accept);
      return { ok: true, sessionId, snapshot: discussionSessionCore.getSnapshot(sessionId!) };
    }

    // info 附件：file 消息入历史并触发 LLM 回合（异步即忘，立即回最新快照）
    case 'attach': {
      requireParam(sessionId, 'sessionId');
      if (typeof name !== 'string' || name.length === 0) {
        throw new Error('attach 指令缺少 name 参数');
      }
      if (typeof content !== 'string' || content.length === 0) {
        throw new Error('attach 指令缺少 content 参数');
      }
      void discussionSessionCore.handleAttachment(sessionId, name, content);
      return { ok: true, sessionId, snapshot: discussionSessionCore.getSnapshot(sessionId!) };
    }

    // info 未知指令统一抛错
    default:
      throw new Error(`未知会话指令: ${String(action)}`);
  }
}

export default discussionSessionHandler;

// info 清空会话核心会话表（仅测试隔离使用；白盒走内部 Map 引用）
export function resetForTest(): void {
  const internals = discussionSessionCore as unknown as { sessions: Map<string, unknown> };
  internals.sessions.clear();
}
