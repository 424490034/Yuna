/**
 * liveTurn — 进行中轮次的可重放快照类型（主进程累积、渲染层重放）
 *
 * 只在「轮次尚未落库」期间使用：窗口重进 / 切回会话时，渲染层无本地流式缓冲，
 * 靠主进程累积的片段序列恢复正文、思考与工具卡片。
 */
import type { ToolRenderDetails } from './toolRenderDetails';

/** 团队角色域（与渲染层 TeamRoleScope 同形；主进程侧独立定义避免跨进程 import） */
export type LiveTeamRoleScope = {
  /** 任务 id（lead 域为 lead 任务标识） */
  teamTaskId: string;
  /** 专家 id */
  teamExpertId: string;
  /** 角色种类 */
  teamRoleKind: 'specialist' | 'reviewer' | 'lead';
  /** 专家名称 */
  teamExpertName: string;
  /** 角色类型 */
  teamRoleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
};

/** 实时轮次片段（与渲染层流式块折叠口径一致；子代理片段不入主聊天） */
export type LiveTurnFragment =
  | { type: 'delta'; text: string }
  | { type: 'thinking_delta'; text: string }
  | { type: 'tool_input_delta'; name: string; partialJson: string; index: number }
  | { type: 'tool_call'; name: string; args: string; toolCallId: string }
  | {
      type: 'tool_result';
      name: string;
      result: string;
      success: boolean;
      toolCallId: string;
      mediaPath?: string;
      displayTargets?: string[];
    }
  | {
      type: 'tool_render_details';
      toolCallId: string;
      name?: string;
      details: ToolRenderDetails;
    }
  | { type: 'tool_progress'; name: string; phase: string; detail?: string };

/** 单个团队角色域的实时内容（按 teamRoleScope 分桶，重放进专家工作流） */
export interface LiveTurnRoleSnapshot {
  /** 角色域 */
  scope: LiveTeamRoleScope;
  /** 该域已产出正文 */
  text: string;
  /** 该域已产出思考 */
  thinking: string;
  /** 该域可重放片段序列 */
  fragments: LiveTurnFragment[];
  /** 该域最后更新时刻 */
  updatedAt: number;
}

/** 进行中轮次快照（threads:messages / agent:getSession 附带） */
export interface LiveTurnSnapshot {
  /** 归属线程 */
  threadId: string;
  /** 轮次开始时间戳（流计时基准） */
  startedAt: number;
  /** 首个可见 token 到达时间戳（未到达为 null） */
  firstTokenAt: number | null;
  /** 最后更新时刻 */
  updatedAt: number;
  /** 主聊天已产出正文（正文增量拼接，供纯文本回退展示） */
  text: string;
  /** 主聊天已产出思考（思考增量拼接） */
  thinking: string;
  /** 主聊天可重放片段序列（相邻同类增量已合并） */
  fragments: LiveTurnFragment[];
  /** 团队角色域实时内容（普通轮次为空数组） */
  roles: LiveTurnRoleSnapshot[];
}
