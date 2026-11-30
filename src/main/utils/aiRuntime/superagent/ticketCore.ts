// info 工单模型：领域事实类型 + 阶段判定纯函数 + 重试资格
// info 阶段是「事实 → 阶段」的映射，不是状态机；重启后直接由事实重算，无需重放迁移
// info 纯函数，无 I/O

/** 准入强度 */
export type Strength = 'explicit' | 'inferred';

/** 派工状态 */
export type AssignmentState = 'pending' | 'running' | 'ended';

/** 报告状态 */
export type ReportState = 'progress' | 'waiting' | 'ready' | 'blocked' | 'failed' | 'dropped';

/** 工单结束去向 */
export type TicketOutcome = 'completed' | 'merged' | 'closed' | 'dropped' | 'stopped';

/** 结束人 */
export type TicketEndBy = 'executor' | 'human';

/** 派工记录（工单与一次 executor 实例的绑定） */
export interface Assignment {
  /** 派工 id */
  id: string;
  /** 状态 */
  state: AssignmentState;
  /** 建立时刻 */
  createdAt: string;
  /** 开始执行时刻 */
  startedAt?: string;
  /** 结束时刻 */
  endedAt?: string;
  /** 结束原因 */
  endedReason?: string;
  /** 最近报告 */
  report?: { state: ReportState; summary: string; at: string };
  /** 输入最近送达时刻（不早于报告时刻说明工单已被输入唤醒） */
  deliveredAt?: string;
  /** 最近一次接收输入的派工 id（重试时据此把未被读走的输入放回队列） */
  deliveredTo?: string;
  /** 一轮结束且无事可做的时刻 */
  idleAt?: string;
}

/** 工单输入（Thread 上的 Trigger 或人工注记） */
export type TicketInput =
  | {
      /** 输入 id */
      id: string;
      /** 类型 */
      kind: 'trigger';
      /** 来源 Trigger id */
      triggerId: string;
      /** 时刻 */
      at: string;
      /** 备注 */
      note?: string;
      /** 是否人写 */
      human?: true;
      /** 是否仅经上下文 Thread 到达 */
      context?: true;
      /** 被读入轮次的时刻 */
      readAt?: string | null;
    }
  | {
      /** 输入 id */
      id: string;
      /** 类型 */
      kind: 'note';
      /** 注记文本 */
      text: string;
      /** 时刻 */
      at: string;
    };

/** 等待人工回答的问题 */
export interface Attention {
  /** 问题 id */
  id: string;
  /** 问题文本 */
  question: string;
  /** 提出该问题的人发消息 id（回答回到它的会话） */
  triggerId?: string;
}

/** 工单跟随的 Thread（自有 = 工单开出的 PR；非自有 = 上下文 Thread） */
export interface Follow {
  /** Thread 键 */
  thread: string;
  /** 是否工单自己开出 */
  own: boolean;
  /** 关闭记录（未关闭时无） */
  closed?: { at: string; outcome: 'merged' | 'closed' };
}

/** 工单状态（业务态，与会话技术态并存） */
export interface Ticket {
  /** 工单 id */
  id: string;
  /** 标题 */
  title: string;
  /** 发起决定 id */
  decisionId: string;
  /** 授权（不可变） */
  mandate: {
    /** 强度 */
    strength: Strength;
    /** 批准时的策略版本 */
    policyVersion: string;
    /** gate 依据 */
    basis: Record<string, unknown>;
    /** 请求者 */
    actor: { source: string; id: string };
    /** 工作范围 */
    scope: string;
  };
  /** 结束记录（开启时无） */
  ended?: { at: string; by: TicketEndBy; outcome: TicketOutcome; reason?: string };
  /** 等待人回答的问题 */
  attention?: Attention;
  /** 派工历史（按时间升序） */
  assignments: Assignment[];
  /** 已被 worker 报告回答过的人消息 id（同一问题不重复回答） */
  answered?: string[];
  /** 跟随的 Thread（有值时 ready 不直接结束，等其全部关闭） */
  follows?: Follow[];
  /** 输入 */
  inputs: TicketInput[];
  /** 未投递的输入 id */
  undelivered: string[];
  /** 发起 Trigger 与所属批次 */
  origin: { triggerId: string; triggerIds: string[] };
  /** 创建时刻 */
  createdAt: string;
  /** 更新时刻 */
  updatedAt: string;
  /** 最近一次输入投递失败 */
  delivery?: { error: string; at: string };
}

/** 工单阶段（首个匹配即胜） */
export type TicketStage =
  | { stage: 'person'; action: 'delivery' | 'answer' | 'review' | 'blocked' | 'failed' }
  | { stage: 'working'; action?: 'queued' }
  | { stage: 'idle' }
  | { stage: 'ended' };

/**
 * 取最新派工。
 * @param ticket 工单
 * @returns 最新派工；无派工返回 undefined
 */
export const latestAssignment = (ticket: Pick<Ticket, 'assignments'>): Assignment | undefined =>
  ticket.assignments.at(-1);

/**
 * 判断工单是否在等人：最新派工报告 blocked/failed 且此后无人发消息。
 * info 人一发消息即解除等待，界面反馈与事实一致。
 * @param ticket 工单
 * @returns 是否等待人
 */
export function waitsForPerson(ticket: Ticket): boolean {
  const report = latestAssignment(ticket)?.report;
  if (report?.state !== 'blocked' && report?.state !== 'failed') {
    return false;
  }
  // info 报告之后有人发过非上下文消息即视为已恢复推进
  return !ticket.inputs.some(
    (input) => input.kind === 'trigger' && input.human && !input.context && input.at > report.at,
  );
}

/**
 * 判定工单阶段（自上而下，首个匹配即胜）。
 * @param ticket 工单
 * @returns 阶段
 */
export function ticketStage(ticket: Ticket): TicketStage {
  if (ticket.ended) {
    return { stage: 'ended' };
  }
  if (ticket.delivery) {
    return { stage: 'person', action: 'delivery' };
  }
  if (ticket.attention) {
    return { stage: 'person', action: 'answer' };
  }

  const assignment = latestAssignment(ticket);
  const report = assignment?.report?.state;

  if (report === 'ready') {
    return { stage: 'person', action: 'review' };
  }
  // info blocked/failed 只在此后无人发消息时仍算「等人」，人回过消息即回到 working
  if ((report === 'blocked' || report === 'failed') && waitsForPerson(ticket)) {
    return { stage: 'person', action: report };
  }
  if (!assignment || assignment.state === 'pending') {
    return { stage: 'working', action: 'queued' };
  }
  if (report === 'waiting' || assignment.state === 'ended') {
    return { stage: 'idle' };
  }
  return { stage: 'working' };
}

/**
 * 判断工单是否可重试。
 * info 仅两种情形：等人（blocked/failed 后无新消息）或输入投递失败。
 * @param ticket 工单
 * @returns 是否可重试
 */
export function canRetry(ticket: Ticket): boolean {
  return !ticket.ended && (waitsForPerson(ticket) || Boolean(ticket.delivery));
}

/**
 * 判断工单是否仍开启。
 * @param ticket 工单
 * @returns 是否开启
 */
export const liveTicket = (ticket: Pick<Ticket, 'ended'>): boolean => !ticket.ended;

/**
 * 阶段是否属于 person（需要人介入）。
 * @param stage 阶段
 * @returns 是否需要人
 */
export const isPersonStage = (stage: TicketStage): boolean => stage.stage === 'person';
