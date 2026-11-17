// info ACP 流式适配器（T21）：NormalizedAcpUpdate + lifecycle → AcpChatDraft 增量折叠
// info 与 liveAgentBlocks reducer 同构（纯函数 + 不可变更新）；gen/seq 双过滤防僵尸流与乱序

import type {
  AcpCommandDef,
  AcpConfigOption,
  AcpEventPayload,
  AcpPlanEntry,
  AcpSessionState,
  AcpToolCallContent,
  PendingElicitation,
  PendingPermission,
} from '../../../../../../../shared/types/codeCliAcp';
import { sanitizeAcpRawOutput, type AcpRawOutput } from './acpToolOutput';

// info ACP 实时块：正文/思考/工具/计划/命令/原始透传（T22 渲染分派依据）
export type AcpLiveBlock =
  | { id: string; type: 'text'; text: string }
  | { id: string; type: 'thinking'; text: string; startedAt: number; endedAt?: number }
  | {
      id: string;
      type: 'tool';
      toolCallId: string;
      title: string;
      toolKind: string;
      status: string;
      content?: AcpToolCallContent[];
      rawInput?: unknown;
      /** 工具原始输出（含内联 base64 图片；T22 图片卡数据源，渲染前脱敏） */
      rawOutput?: unknown;
      /** 关联 toolCallId 的终端输出累积（terminal_output 事件；T22 command 卡正文） */
      terminalText?: string;
    }
  | { id: string; type: 'plan'; entries: AcpPlanEntry[] }
  | { id: string; type: 'commands'; commands: AcpCommandDef[] }
  | { id: string; type: 'agent_specific'; raw: unknown };

// info config_sync 快照（会话头徽标与选择器数据源；T23 消费；T26 含 YOLO 态；T29 含动态 configOptions）
export type AcpConfigSnapshot = {
  model?: string;
  mode?: string;
  usage?: { used?: number; total?: number };
  yoloAutoAnswer?: boolean;
  // info 动态配置项全量（T29 实测：config_option_update 推送，选择器候选刷新）
  options?: AcpConfigOption[];
};

// info 回合无响应状态（warning 仅提示；aborting 已进入自动中止）
export type AcpStallInfo = {
  // info 告警阶段
  phase: 'warning' | 'aborting';
  // info 距最近活动的空闲时长（ms）
  idleMs: number;
};

// info 单线程 ACP 流式草稿：块序列 + 会话级状态（lifecycle 承载）
export type AcpChatDraft = {
  blocks: AcpLiveBlock[];
  // info 最近一次 config_sync（模型/模式/上下文用量）
  config: AcpConfigSnapshot;
  // info 最近一次会话状态（lifecycle.state_change；null = 尚未收到状态事件）
  sessionState: AcpSessionState | null;
  // info 最近一次状态消息（如「CLI 会话已失效，已重建」）
  stateMessage?: string;
  // info 挂起权限列表（lifecycle.permission_pending 全量覆盖；T25 权限卡数据源）
  pendingPermissions: PendingPermission[];
  // info 待填写 elicitation 表单（lifecycle.elicitation_pending 全量覆盖）
  pendingElicitations: PendingElicitation[];
  // info 消息队列（lifecycle.queue_sync 全量覆盖；T27 队列 UI 数据源）
  queue: { id: string; text: string }[];
  // info 回合无响应提示（lifecycle.turn_stalled 写入；回合活动/终结后清空）
  stall: AcpStallInfo | null;
};

// info per-thread 流式状态条目（订阅层维护；boundGen 跟随唤醒后递增的代次）
export type AcpStreamEntry = {
  draft: AcpChatDraft;
  // info 已应用的最大事件序号（乱序/重放丢弃）
  lastSeq: number;
  // info 当前绑定代次（初始取 binding.gen；收到更大 gen 事件时跟随）
  boundGen: number;
  // info 回合进行中标记（T24 防御：发送置位；15s 无活动/终态事件收敛）
  turnActive: boolean;
  // info 最近事件到达时间戳（T24 防御：15s 无活动自动判定回合完成）
  lastEventAt: number;
  // info 最近一次 STATE 对账时间（限流：避免挂死时每 2s 轮询）
  lastReconcileAt: number;
};

// info 块 id 自增（模块级，仅渲染层内存语义）
let blockSeq = 0;

/** 生成块 id */
function nextId(prefix: string): string {
  blockSeq += 1;
  return `acp-${prefix}-${blockSeq}`;
}

/** 空草稿工厂 */
export function createEmptyAcpChatDraft(): AcpChatDraft {
  return {
    blocks: [],
    config: {},
    sessionState: null,
    pendingPermissions: [],
  pendingElicitations: [],
    queue: [],
    stall: null,
  };
}

/** 空 per-thread 条目工厂（boundGen 由订阅层从 binding 初始化） */
export function createEmptyAcpStreamEntry(boundGen: number): AcpStreamEntry {
  return {
    draft: createEmptyAcpChatDraft(),
    lastSeq: 0,
    boundGen,
    turnActive: false,
    lastEventAt: Date.now(),
    lastReconcileAt: 0,
  };
}

/** 闭合尾部未结束的 thinking 块（新正文/工具事件到达时） */
function closeTrailingThinking(blocks: AcpLiveBlock[]): AcpLiveBlock[] {
  const last = blocks[blocks.length - 1];
  if (!last || last.type !== 'thinking' || last.endedAt != null) {
    return blocks;
  }
  const copy = blocks.slice(0, -1);
  copy.push({ ...last, endedAt: Date.now() });
  return copy;
}

/** 追加正文增量（尾块为 text 时合并，否则新建） */
function appendText(blocks: AcpLiveBlock[], piece: string): AcpLiveBlock[] {
  if (!piece) {
    return blocks;
  }
  const last = blocks[blocks.length - 1];
  if (last?.type === 'text') {
    const copy = blocks.slice(0, -1);
    copy.push({ ...last, text: last.text + piece });
    return copy;
  }
  return [...blocks, { id: nextId('txt'), type: 'text' as const, text: piece }];
}

/** 追加思考增量（尾块为未闭合 thinking 时合并，否则新建） */
function appendThinking(blocks: AcpLiveBlock[], piece: string): AcpLiveBlock[] {
  if (!piece) {
    return blocks;
  }
  const last = blocks[blocks.length - 1];
  if (last?.type === 'thinking' && last.endedAt == null) {
    const copy = blocks.slice(0, -1);
    copy.push({ ...last, text: last.text + piece });
    return copy;
  }
  return [...blocks, { id: nextId('think'), type: 'thinking' as const, text: piece, startedAt: Date.now() }];
}

/** 按工具调用 id 定位块下标 */
function findToolIndex(blocks: AcpLiveBlock[], toolCallId: string): number {
  return blocks.findIndex((b) => b.type === 'tool' && b.toolCallId === toolCallId);
}

/** 应用单条 update 到块列表（不可变） */
function applyUpdate(blocks: AcpLiveBlock[], update: AcpEventPayload['update']): AcpLiveBlock[] {
  if (!update) {
    return blocks;
  }
  switch (update.kind) {
    case 'message_delta': {
      // info 正文增量：先闭合尾部思考，再合并/新建 text 块
      return appendText(closeTrailingThinking(blocks), update.text);
    }
    case 'thinking_delta': {
      return appendThinking(blocks, update.text);
    }
    case 'tool_call': {
      // info 工具调用：同 toolCallId 幂等更新，否则闭合尾部思考后新建块
      const idx = findToolIndex(blocks, update.toolCallId);
      if (idx >= 0) {
        const copy = blocks.slice();
        const cur = copy[idx] as Extract<AcpLiveBlock, { type: 'tool' }>;
        copy[idx] = {
          ...cur,
          title: update.title,
          toolKind: update.toolKind,
          status: update.status,
          ...(update.content ? { content: update.content } : {}),
          ...(update.rawInput !== undefined ? { rawInput: update.rawInput } : {}),
          ...(update.rawOutput !== undefined ? { rawOutput: sanitizeAcpRawOutput(update.rawOutput as AcpRawOutput | undefined) } : {}),
        };
        return copy;
      }
      return [
        ...closeTrailingThinking(blocks),
        {
          id: nextId('tool'),
          type: 'tool' as const,
          toolCallId: update.toolCallId,
          title: update.title,
          toolKind: update.toolKind,
          status: update.status,
          ...(update.content ? { content: update.content } : {}),
          ...(update.rawInput !== undefined ? { rawInput: update.rawInput } : {}),
          ...(update.rawOutput !== undefined ? { rawOutput: sanitizeAcpRawOutput(update.rawOutput as AcpRawOutput | undefined) } : {}),
        },
      ];
    }
    case 'tool_call_update': {
      // info 工具状态/内容更新：块不存在时忽略（正常流中 tool_call 先行）
      const idx = findToolIndex(blocks, update.toolCallId);
      if (idx < 0) {
        return blocks;
      }
      const copy = blocks.slice();
      const cur = copy[idx] as Extract<AcpLiveBlock, { type: 'tool' }>;
      copy[idx] = {
        ...cur,
        ...(update.status !== undefined ? { status: update.status } : {}),
        ...(update.content ? { content: update.content } : {}),
        ...(update.rawOutput !== undefined ? { rawOutput: sanitizeAcpRawOutput(update.rawOutput as AcpRawOutput | undefined) } : {}),
      };
      return copy;
    }
    case 'plan_update': {
      // info 计划卡：覆盖式单块（同块更新不堆积）
      const idx = blocks.findIndex((b) => b.type === 'plan');
      const block: AcpLiveBlock = { id: nextId('plan'), type: 'plan', entries: update.entries };
      if (idx >= 0) {
        const copy = blocks.slice();
        copy[idx] = { ...block, id: (copy[idx] as { id: string }).id };
        return copy;
      }
      return [...closeTrailingThinking(blocks), block];
    }
    case 'available_commands_update': {
      // info 动态命令：覆盖式单块；空命令视为撤销，移除已有块且不新建
      const idx = blocks.findIndex((b) => b.type === 'commands');
      if (update.commands.length === 0) {
        if (idx >= 0) {
          const copy = blocks.slice();
          copy.splice(idx, 1);
          return copy;
        }
        return blocks;
      }
      const block: AcpLiveBlock = { id: nextId('cmd'), type: 'commands', commands: update.commands };
      if (idx >= 0) {
        const copy = blocks.slice();
        copy[idx] = { ...block, id: (copy[idx] as { id: string }).id };
        return copy;
      }
      return [...blocks, block];
    }
    case 'terminal_output': {
      // info 终端输出：按 toolCallId 追加到 tool 块；无关联块时建占位块
      const idx = findToolIndex(blocks, update.toolCallId);
      if (idx >= 0) {
        const copy = blocks.slice();
        const cur = copy[idx] as Extract<AcpLiveBlock, { type: 'tool' }>;
        copy[idx] = { ...cur, terminalText: (cur.terminalText ?? '') + update.chunk };
        return copy;
      }
      return [
        ...blocks,
        {
          id: nextId('tool'),
          type: 'tool' as const,
          toolCallId: update.toolCallId,
          title: '',
          toolKind: 'execute',
          status: 'in_progress',
          terminalText: update.chunk,
        },
      ];
    }
    case 'agent_specific': {
      // info 未知变体：原始 JSON 卡透传（不吞真错误）
      return [...blocks, { id: nextId('raw'), type: 'agent_specific' as const, raw: update.raw }];
    }
    default:
      return blocks;
  }
}

/**
 * 应用一条 ACP 事件：gen/seq 双过滤（不匹配返回 null），通过后折叠进草稿。
 * config_sync 写 draft.config；lifecycle 写会话级状态字段；其余 update 进块列表。
 */
export function applyAcpEvent(
  draft: AcpChatDraft,
  payload: AcpEventPayload,
  ctx: { bindingGen: number; lastSeq: number }
): { draft: AcpChatDraft; lastSeq: number } | null {
  // info 代次过滤：旧代次事件（挂起前/崩溃前）整体丢弃
  if (payload.gen !== ctx.bindingGen) {
    return null;
  }
  // info 序号过滤：重放与乱序丢弃
  if (payload.seq <= ctx.lastSeq) {
    return null;
  }
  // info config_sync：会话级快照（不进块列表）
  if (payload.update?.kind === 'config_sync') {
    const { kind, ...rest } = payload.update;
    void kind;
    return {
      draft: { ...draft, config: { ...draft.config, ...rest } },
      lastSeq: payload.seq,
    };
  }
  // info config_options_sync（T29 实测）：CLI 配置项全量推送（含 currentValue），刷新选择器数据源
  if (payload.update?.kind === 'config_options_sync') {
    return {
      draft: { ...draft, config: { ...draft.config, options: payload.update.options } },
      lastSeq: payload.seq,
    };
  }
  // info 生命周期：写会话级状态字段（渲染层徽标/权限卡/队列 UI 数据源）
  if (payload.lifecycle) {
    const life = payload.lifecycle;
    let next = draft;
    if (life.kind === 'turn_stalled') {
      // info 回合无响应：写入提示态（不与其它生命周期混用；后续活动/终结清空）
      return {
        draft: { ...draft, stall: { phase: life.phase, idleMs: life.idleMs } },
        lastSeq: payload.seq,
      };
    }
    if (life.kind === 'state_change') {
      // info error/disconnected 强制收敛（防 UI 永久转圈）：清回合队列与挂起权限，仅保留状态与消息
      // info（进程退出后旧队列不可续发、旧权限不可答；恢复重建后由 STATE 快照重新水合）
      next = {
        ...draft,
        sessionState: life.state,
        ...(life.message ? { stateMessage: life.message } : {}),
        stall: null,
        ...(life.state === 'error'
          ? { queue: [], pendingPermissions: [], pendingElicitations: [], blocks: [] }
          : {}),
      };
    } else if (life.kind === 'turn_finished') {
      // info 回合终结：正文已落库，blocks 清空（历史由消息列表承载，防双渲染）；
      // info 队列清空（续发已开新回合，queue_sync 事件会重推）
      next = { ...draft, blocks: [], queue: [], stall: null };
    } else if (life.kind === 'permission_pending') {
      next = { ...draft, pendingPermissions: life.list };
    } else if (life.kind === 'elicitation_pending') {
      next = { ...draft, pendingElicitations: life.list };
    } else if (life.kind === 'elicitation_closed') {
      next = { ...draft, pendingElicitations: draft.pendingElicitations.filter((item) => item.requestId !== life.requestId) };
    } else if (life.kind === 'queue_sync') {
      next = { ...draft, queue: life.items };
    }
    // info session_assigned/session_reassigned 仅推进 seq（sid 由 binding 承载）
    return { draft: next, lastSeq: payload.seq };
  }
  // info 更新流：块列表折叠（任何真实活动都视为恢复，清空卡死提示）
  return {
    draft: { ...draft, stall: null, blocks: applyUpdate(draft.blocks, payload.update) },
    lastSeq: payload.seq,
  };
}
