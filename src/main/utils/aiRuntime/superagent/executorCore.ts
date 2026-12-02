// info Executor 编排：一张工单 = 一个会话 + 一个工作目录 + 一串派工
// info launch 预约槽位、执行 prepare、启动派工；delivery 有序投递等待中的输入
// info Provider 接口隔离具体执行体（真实实现走 IDE 对话轮次，测试用 fake）

import { Later, type Effects } from './effectsCore';
import type { WorkerSlots } from './executorSlots';
import type { SuperAgentDomainStore } from './domainStore';
import { latestAssignment, liveTicket, type Ticket } from './ticketCore';
import { runningAssignment } from './ticketEngine';
import type { AssignmentsPart } from './assignmentsPart';
import type { HealthEntry } from './healthBoard';
import type { DeliveryPort } from './deliveryPort';
import { SA_USER_ERRORS, type SaUserErrorCode } from '../../../../shared/ide/superagent/codes';

/** 派工执行体端口（由具体 Worker 实现） */
export interface ExecutorProvider {
  /** 准备工作目录（如 git worktree）；失败视为环境不可用 */
  prepare(input: PrepareInput): Promise<void>;
  /** 启动派工：把工单与首个派工交给 worker */
  launch(input: LaunchInput): Promise<void>;
  /** 把输入投递给运行中的 worker */
  deliver(input: DeliverInput): Promise<void>;
  /** 停止某工单的 worker */
  stop(ticketId: string, reason: string): Promise<void>;
}

/** prepare 入参 */
export interface PrepareInput {
  /** 工单 */
  ticket: Ticket;
  /** 工作目录绝对路径 */
  directory: string;
}

/** launch 入参 */
export interface LaunchInput {
  /** 工单 */
  ticket: Ticket;
  /** 派工 id */
  assignmentId: string;
  /** 工作目录绝对路径 */
  directory: string;
  /** 已可投递的输入 id 列表 */
  undelivered: readonly string[];
}

/** deliver 入参 */
export interface DeliverInput {
  /** 工单 */
  ticket: Ticket;
  /** 派工 id */
  assignmentId: string;
  /** 本次要投递的输入 id */
  inputIds: readonly string[];
  /** 工作目录绝对路径（与 launch 同一解析结果，保证同一工单始终同一根） */
  directory: string;
}

/** 执行环境配置 */
export interface ExecutorSettings {
  /** 工作目录根 */
  directoryRoot: string;
  /** prepare 命令（空字符串表示不执行） */
  prepareCommand: string;
  /** 禁止执行的命令 */
  blockedCommands: readonly string[];
}

/** Executor 依赖 */
export interface ExecutorDeps {
  /** 领域存储 */
  store: SuperAgentDomainStore;
  /** 副作用队列 */
  effects: Effects;
  /** 槽位管理器 */
  slots: WorkerSlots;
  /** 派工与报告 part */
  assignments: AssignmentsPart;
  /** 执行体端口 */
  provider: ExecutorProvider;
  /** worker 健康项 */
  health: HealthEntry;
  /** 执行配置 */
  settings: () => ExecutorSettings;
  /** 是否暂停（暂停时不启动也不投递） */
  paused: () => boolean;
  /** 是否正在关闭 */
  closing: () => boolean;
  /** 工单工作目录 */
  directoryOf: (ticket: Ticket) => string;
  /** 未配置 prepare 命令时使用的真实工作根（异步：宿主按当前 IDE 工作区解析；解析不到返回 undefined） */
  resolveWorkspaceRoot?: () => Promise<string | undefined>;
  /** 投递幂等端口（缺省时不做去重，用于纯逻辑测试） */
  delivery?: DeliveryPort;
}

/** 执行器对外接口 */
export interface Executor {
  /** 入队启动某派工 */
  start(ticket: Ticket, assignmentId: string): void;
  /** 入队把工单的等待输入投递给运行中的派工 */
  deliver(ticket: Ticket): void;
  /** 停止某工单的 worker */
  stop(ticket: Ticket, reason: string): void;
  /** 进程重启后按 oldest-first 恢复：中断在跑的派工、重排 pending 派工 */
  resume(): void;
  /** 当前占用槽位的工单数 */
  activeCount(): number;
}

/**
 * 判断错误是否为瞬态（网络/模型提供商抖动），可退避重试。
 * @param error 错误
 * @returns 是否瞬态
 */
export function transientFailure(error: unknown): boolean {
  const status = (error as { status?: unknown } | undefined)?.status;
  if (typeof status === 'number') {
    return status === 408 || status === 429 || status >= 500;
  }
  const text =
    error instanceof Error
      ? `${error.name} ${error.message} ${String((error as { code?: unknown }).code ?? '')}`
      : String(error);
  return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EPIPE|UND_ERR|socket hang up|fetch failed|network error|overloaded|rate limit|\b(?:408|429|50[0-4])\b/i.test(
    text,
  );
}

/** 瞬态重试上限 */
const TRANSIENT_TRIES = 3;

/** prepare 失败（不自动重试：目录已存在会被当成已准备好） */
export class PrepareFailed extends Error {
  constructor(detail: string) {
    super(`The prepare command failed: ${detail}`);
    this.name = 'PrepareFailed';
  }
}

/**
 * 创建执行器。
 * @param deps 依赖
 * @returns 执行器
 */
export function createExecutor(deps: ExecutorDeps): Executor {
  const { store, effects, slots, assignments, provider } = deps;

  /**
   * 解析本工单的工作目录。
   * info 配置了 prepare 命令时用独立工单目录（由其产出代码检出）；
   * info 未配置时用宿主提供的真实工作根；两者都没有则抛错，绝不落到缓存目录上工作。
   * @param ticket 工单
   * @returns 工作目录绝对路径
   */
  const resolveTicketDirectory = async (ticket: Ticket): Promise<string> => {
    const settings = deps.settings();
    if (settings.prepareCommand.trim()) {
      return deps.directoryOf(ticket);
    }
    const root = deps.resolveWorkspaceRoot
      ? await deps.resolveWorkspaceRoot()
      : settings.directoryRoot;
    if (!root || !root.trim()) {
      // info 无工作区时立即失败并说明原因，而不是在缓存目录里空转
      throw new PrepareFailed(
        'No workspace is open in the IDE and no prepare command is configured, so the worker has nowhere to work',
      );
    }
    return root;
  };

  /** 瞬态失败计数（key: assignment id 或 launch:<assignment id>） */
  const transient = new Map<string, number>();

  /** 记录 worker 失败并上报健康 */
  const failTicket = (ticketId: string, detail: string): void => {
    try {
      assignments.report(ticketId, { state: 'failed', summary: detail.slice(0, 500) });
    } catch (error) {
      deps.health.set({ state: 'error', detail: String(error), at: new Date().toISOString() });
    }
  };

  /**
   * 判断错误是否还有重试机会（同时累加计数）。
   * @param key 计数键
   * @param error 错误
   * @returns 是否继续重试
   */
  const retries = (key: string, error: unknown): boolean => {
    const tries = transient.get(key) ?? 0;
    if (!transientFailure(error) || tries >= TRANSIENT_TRIES) {
      transient.delete(key);
      return false;
    }
    transient.set(key, tries + 1);
    return true;
  };

  /** 启动一个已入队的派工 */
  const launchQueued = async (ticketId: string, assignmentId: string): Promise<void> => {
    const ticket = store.getTicket(ticketId);
    const latest = ticket ? latestAssignment(ticket) : undefined;
    // info 工单已结束、已被新派工取代、或已不是 pending 时不再启动
    if (!ticket || !liveTicket(ticket) || latest?.id !== assignmentId || latest.state !== 'pending') {
      return;
    }
    slots.reserve(ticketId, 'launch');
    try {
      await launch(ticket, assignmentId);
      transient.delete(`launch:${assignmentId}`);
    } catch (error) {
      if (deps.closing() || error instanceof Later) {
        throw error;
      }
      // info prepare 失败不自动重试（目录已存在会被误判为已准备好），直接标失败等人处理
      if (!(error instanceof PrepareFailed) && retries(`launch:${assignmentId}`, error)) {
        throw error;
      }
      const detail = String(error instanceof Error ? error.message : error);
      try {
        failTicket(ticketId, detail);
      } catch {
        // info 工单已结束等情况忽略
      }
    } finally {
      slots.free(ticketId);
    }
  };

  /** 真正启动派工 */
  const launch = async (ticket: Ticket, assignmentId: string): Promise<void> => {
    // info 每次都重新确认授权：等待期间工单可能已结束、被暂停、或换了派工
    const current = (): boolean => {
      if (deps.closing()) {
        throw new Error('Super-agent is stopping');
      }
      if (deps.paused()) {
        throw new Later('Processing is paused');
      }
      const stored = store.getTicket(ticket.id);
      return Boolean(
        stored && liveTicket(stored) && latestAssignment(stored)?.id === assignmentId,
      );
    };
    if (!current()) {
      return;
    }
    const directory = await resolveTicketDirectory(ticket);
    // info 目录先准备好（存在即视为已准备），prepare 失败直接抛 PrepareFailed
    await provider.prepare({ ticket, directory });
    if (!current()) {
      return;
    }
    const stored = store.getTicket(ticket.id);
    if (!stored) {
      return;
    }
    /** 首次派发同样是一次输入投递，纳入幂等记账 */
    const launchRequest = {
      ticketId: stored.id,
      assignmentId,
      inputIds: [...stored.undelivered],
    };
    if (launchRequest.inputIds.length) {
      deps.delivery?.begin(launchRequest);
    }
    // info 先标记 running 再派发：整轮派发是长任务，否则工单会整轮都显示 queued
    assignments.started(ticket.id, assignmentId);
    await provider.launch({
      ticket: stored,
      assignmentId,
      directory,
      undelivered: stored.undelivered,
    });
    if (launchRequest.inputIds.length) {
      deps.delivery?.confirm(launchRequest);
    }
    // info 首批输入已随 launch 提示一并交给 worker，这里要显式标记送达，
    // info 否则 delivery 会把同一批输入再投一遍，形成对同一线程的并发派发
    if (launchRequest.inputIds.length) {
      assignments.delivered(ticket.id, assignmentId, launchRequest.inputIds);
    }
    if (!current()) {
      return;
    }
    // info 轮次正常结束但 worker 未交任何报告：按失败收口，
    // info 否则 assignment 永远 running、工单永远 working，且 canRetry=false 连重试入口都不会出现
    const settled = store.getTicket(ticket.id);
    if (settled && !latestAssignment(settled)?.report) {
      failTicket(ticket.id, 'The worker turn ended without an orchestrator_report');
    }
    // info 派工开始后立刻排一次投递（只针对 launch 之后新到的输入）
    effects.enqueue('delivery', ticket.id, { ticketId: ticket.id });
  };

  /** 投递工单等待中的输入 */
  const deliverQueued = async (ticketId: string): Promise<void> => {
    const ticket = store.getTicket(ticketId);
    const target = ticket && liveTicket(ticket) ? runningAssignment(ticket) : undefined;
    if (!ticket || !target || !ticket.undelivered.length) {
      return;
    }
    /** 本次要投递的输入 id */
    const inputIds = [...ticket.undelivered];
    /** 投递请求（幂等键组成） */
    const request = { ticketId, assignmentId: target.id, inputIds };
    // info 已送达过同一批输入时直接记为已送，避免重试/重启把同一批内容投递两遍
    if (deps.delivery?.alreadyDelivered(request)) {
      assignments.delivered(ticketId, target.id, inputIds);
      return;
    }
    deps.delivery?.begin(request);
    try {
      await provider.deliver({
        ticket,
        assignmentId: target.id,
        inputIds,
        directory: await resolveTicketDirectory(ticket),
      });
    } catch (error) {
      // info 失败即撤销在飞记账，允许该批输入重试
      deps.delivery?.fail(request);
      if (deps.closing() || error instanceof Later) {
        throw error;
      }
      // info 投递失败记在工单上（不报健康 error），等人重试或新消息唤醒
      const current = store.getTicket(ticketId);
      if (current && liveTicket(current) && runningAssignment(current)?.id === target.id) {
        assignments.deliveryFailed(ticketId, target.id, String(error));
      }
      throw error;
    }
    deps.delivery?.confirm(request);
    const after = store.getTicket(ticketId);
    if (!after || !liveTicket(after) || runningAssignment(after)?.id !== target.id) {
      return;
    }
    assignments.delivered(ticketId, target.id, inputIds);
  };

  /** 注册 launch 与 delivery 两种 handler */
  effects.handle(
    'launch',
    async (payload, _key) => {
      await launchQueued(payload.ticketId, payload.assignmentId);
    },
    {
      limit: () => (deps.paused() ? 0 : Math.max(0, slots.launches())),
      retry: [5_000, 300_000],
    },
  );

  effects.handle(
    'delivery',
    async (payload) => {
      await deliverQueued(payload.ticketId);
    },
    { limit: () => (deps.paused() ? 0 : 4), quiet: true },
  );

  return {
    start(ticket: Ticket, assignmentId: string): void {
      effects.enqueue('launch', assignmentId, { ticketId: ticket.id, assignmentId });
    },

    deliver(ticket: Ticket): void {
      effects.enqueue('delivery', ticket.id, { ticketId: ticket.id });
    },

    stop(ticket: Ticket, reason: string): void {
      transient.delete(ticket.id);
      void provider.stop(ticket.id, reason).catch((error: unknown) => {
        deps.health.set({ state: 'error', detail: String(error), at: new Date().toISOString() });
      });
    },

    resume(): void {
      // info oldest-first：按建单时间升序恢复，避免新单插到旧单前面
      const open = store
        .listOpenTickets()
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      for (const ticket of open) {
        const running = runningAssignment(ticket);
        const latest = latestAssignment(ticket);
        if (running) {
          // info 进程内重启：worker 还在跑，先停掉并标记中断，由 Worker 恢复提示接管
          void provider.stop(ticket.id, 'Super-agent restarted').catch(() => undefined);
          try {
            assignments.report(ticket.id, {
              state: 'failed',
              summary: 'Super-agent restarted while this assignment was running',
            });
          } catch {
            // info 工单已结束则忽略
          }
        } else if (latest?.state === 'pending' && !waitsForPersonOf(ticket)) {
          effects.enqueue('launch', latest.id, {
            ticketId: ticket.id,
            assignmentId: latest.id,
          });
        }
      }
    },

    activeCount(): number {
      return store.listOpenTickets().filter((ticket) => Boolean(runningAssignment(ticket))).length;
    },
  };
}

/**
 * 工单是否在等人（blocked/failed 后无新消息）。
 * @param ticket 工单
 * @returns 是否等人
 */
function waitsForPersonOf(ticket: Ticket): boolean {
  const report = latestAssignment(ticket)?.report;
  if (report?.state !== 'blocked' && report?.state !== 'failed') {
    return false;
  }
  return !ticket.inputs.some(
    (input) => input.kind === 'trigger' && input.human && !input.context && input.at > report.at,
  );
}

/** 派工拒绝码文案（供工具层复用） */
export const EXECUTOR_REFUSAL_TEXT: Record<string, string> = {
  notRetryable: SA_USER_ERRORS.notRetryable[1],
  ticketEnded: SA_USER_ERRORS.ticketEnded[1],
};

/** 构造执行环境变量（不含凭据） */
export function executionVariables(input: {
  directory: string;
  ticketId: string;
  blockedCommands: readonly string[];
}): Record<string, string> {
  return {
    SUPERAGENT_DIR: input.directory,
    SUPERAGENT_TICKET: input.ticketId,
    SUPERAGENT_BLOCKED_COMMANDS: input.blockedCommands.join(','),
  };
}

/** 断言错误码存在（类型约束用） */
export type ExecutorErrorCode = SaUserErrorCode;
