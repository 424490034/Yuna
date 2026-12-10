import { app, BrowserWindow } from 'electron';
import { aiLogger } from '../logger';
import {
  getIdeRunningTurnSummaries,
  listSubAgentSnapshotViews,
  type SubAgentSnapshotView,
} from '../aiRuntime/ide/chat/ideChatService';
import { readSnapshot } from '../nodeServer/server/ideAsync/chatRpc';
import { readIdeUsageEvents } from '../aiRuntime/ide/chat/usageStatsService';
import { readIdeUsageStatsSetting } from '../aiRuntime/ide/chat/ideChatService';
import {
  buildPeakContext,
  aggregateThreadUsage,
  aggregateUsageByHour,
  aggregateUsageByDay,
  type ThreadUsageSummary,
  type HourBucket,
  type DayBucket,
} from './petUsageCost';
import { getPetSettingsStore } from './petSettingsStore';
import { scanPetPacks } from './petPackScanner';
import { resolvePetBuiltinAssetsRoot } from './petAssetPaths';
import { initPetDeepBridge } from './petDeepBridge';
import { isPetChatThreadId, notifyPetWaitingInput, notifyPetWorkEnd } from './petNotify';
import type { PetSettingsSnapshot, PriceCurrency } from './petSettings';

/** 桌宠事件 IPC 频道名（preload 侧同名常量白名单校验） */
export const PET_DESKTOP_EVENT_CHANNEL = 'pet-desktop:event';

/** 长任务提醒阈值（毫秒，与原库默认一致） */
const LONG_WORK_THRESHOLD_MS = 10 * 60 * 1000;

/** 轮询间隔（毫秒） */
const POLL_INTERVAL_MS = 1000;

/** 收工事件负载 */
export type PetWorkEndPayload = {
  type: 'work-end';
  threadId: string;
  /** 任务标题（线程 title） */
  title: string;
  /** 用时（毫秒） */
  durationMs: number;
  /** 是否成功完成（false=失败/中止） */
  ok: boolean;
  /** 结果摘要（截断） */
  resultSummary: string;
  /** 本轮 token 用量与费用（costEnabled 开启时计算；关闭时 tokens 有值费用为 0） */
  usage: ThreadUsageSummary | null;
};

/** 用量报表事件负载（📊 看板数据源；收工后随 work-end 推送） */
export type PetUsageReportPayload = {
  type: 'usage-report';
  /** 报表币种（全局统计币种） */
  currency: PriceCurrency;
  /** 近 24 小时小时桶 */
  hours: HourBucket[];
  /** 近 7 天日桶 */
  days: DayBucket[];
  /** 近 24 小时汇总 */
  recent24h: { total: number; tokens: number; turns: number; currency: PriceCurrency };
  /** 今日（北京）汇总 */
  today: { total: number; tokens: number; turns: number; currency: PriceCurrency };
  /** 缓存命中率（prompt 侧：cacheRead/(input+cacheWrite+cacheRead)；无数据为 null） */
  cacheHitRate: number | null;
};

/** 开工事件负载 */
export type PetWorkStartPayload = {
  type: 'work-start';
  threadId: string;
  /** 任务标题（线程 title） */
  title: string;
};

/** 长任务事件负载 */
export type PetWorkLongPayload = {
  type: 'work-long';
  threadId: string;
  /** 任务标题 */
  title: string;
  /** 已运行时长（毫秒） */
  durationMs: number;
};

/** 等待输入事件负载 */
export type PetWaitingInputPayload = {
  type: 'waiting-input';
  threadId: string;
  /** 任务标题 */
  title: string;
  /** 输入摘要（截断） */
  inputSummary: string;
};

/** 子任务终态事件负载 */
export type PetSubTaskSettledPayload = {
  type: 'subtask-settled';
  /** 子任务 id（ta-N） */
  taskId: string;
  /** 归属线程 id（跳转目标） */
  threadId: string;
  /** 任务标题（prompt 首行截断） */
  title: string;
  /** 是否成功 */
  ok: boolean;
  /** 用时（毫秒） */
  durationMs: number;
  /** 结果摘要（截断） */
  resultSummary: string;
  /** 子任务用量与费用（usage 事件含子任务线程时聚合；无数据为 null） */
  usage: ThreadUsageSummary | null;
};

/** 通用提醒事件负载（番茄钟/深夜关怀等本地提醒经桥推送） */
export type PetNoticePayload = {
  type: 'notice';
  /** 提醒类别 */
  kind: 'pomodoro' | 'night-care';
  /** 提醒文案 */
  text: string;
};

/** 下载通知事件负载（任务/操作/引擎；开关在设置页控制） */
export type PetDownloadNoticePayload = {
  type: 'download-notice';
  /** 通知类别（task=任务状态；operation=用户操作；engine=引擎状态） */
  kind: 'task' | 'operation' | 'engine';
  /** 是否成功（失败/取消/引擎异常为 false） */
  ok: boolean;
  /** 标题 */
  title: string;
  /** 详情 */
  body: string;
  /** 语音播报文本（比气泡更短） */
  speech: string;
};

/** 工作输出打字机事件负载 */
export type PetWorkOutputPayload = {
  type: 'work-output';
  threadId: string;
  /** 最近 assistant 输出尾部（截断，供打字机气泡） */
  text: string;
};

/** 工具级事件负载（工具开始/结束；驱动桌宠细节联动动画与气泡） */
export type PetToolEventPayload = {
  type: 'tool-event';
  threadId: string;
  /** 事件阶段（start=工具开始；done=成功结束；fail=失败） */
  phase: 'start' | 'done' | 'fail';
  /** 工具名（内核 toolName） */
  toolName: string;
  /** 工具展示名（内核归一化，如 写文件/跑命令/搜索） */
  toolLabel: string;
  /** 输入摘要（截断；如文件路径/命令首行） */
  summary: string;
  /** 耗时（毫秒；仅 done/fail 携带） */
  durationMs?: number;
};

/** 里程碑事件负载（git 提交/测试通过；驱动庆祝动画与统计气泡） */
export type PetMilestonePayload = {
  type: 'milestone';
  /** 里程碑类别（git-commit=提交成功；tests-pass=测试全过） */
  kind: 'git-commit' | 'tests-pass';
  /** 气泡文案（含统计，如「已提交 3 个文件」/「测试 42 通过」） */
  text: string;
  /** 关联线程（可空；空时点击不跳转） */
  threadId: string | null;
};

/** 等待人工交互事件负载（用户输入请求/工具审批门；比轮询快且带类别） */
export type PetInteractionPayload = {
  type: 'interaction';
  threadId: string;
  /** 类别（input=请求用户输入；approval=工具审批门） */
  kind: 'input' | 'approval';
  /** 任务标题 */
  title: string;
};

/** 轮次失败事件负载（驱动安慰表达） */
export type PetTurnFailedPayload = {
  type: 'turn-failed';
  threadId: string;
  /** 任务标题 */
  title: string;
  /** 错误摘要（截断） */
  error: string;
};

/** 语音设置变更事件负载（TTS 参数改动后触发桌宠重取音量/引擎自检） */
export type PetVoiceSettingsChangedPayload = {
  type: 'voice-settings-changed';
};

/** 桌宠事件负载联合 */
export type PetIdeEvent =
  | PetWorkStartPayload
  | PetVoiceSettingsChangedPayload
  | PetWorkEndPayload
  | PetWorkLongPayload
  | PetWaitingInputPayload
  | PetSubTaskSettledPayload
  | PetWorkOutputPayload
  | PetNoticePayload
  | PetDownloadNoticePayload
  | PetUsageReportPayload
  | PetSettingsSnapshot
  | PetToolEventPayload
  | PetMilestonePayload
  | PetInteractionPayload
  | PetTurnFailedPayload;


/** 按当前设置聚合指定线程的用量费用（ide 用量统计未启用或无数据时返回 null） */
const buildThreadUsage = (
  threadId: string,
  fromMs: number,
  toMs: number,
): ThreadUsageSummary | null => {
  try {
    // info ide 用量统计总开关（设置页 usageStats.enabled）关闭时不采集
    if (!readIdeUsageStatsSetting().enabled) {
      return null;
    }
    const events = readIdeUsageEvents();
    if (events.length === 0) {
      return null;
    }
    const pricing = getPetSettingsStore().getSettings().pricing;
    return aggregateThreadUsage(events, threadId, fromMs, toMs, pricing, buildPeakContext(getPetSettingsStore().getSettings()));
  } catch (err) {
    aiLogger.warn(
      `[petIdeEventBridge] 用量聚合失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
};

/** 构建用量报表（近 24 小时小时桶 + 近 7 天日桶 + 汇总/命中率） */
const buildUsageReport = (): PetUsageReportPayload => {
  /** 默认空报表 */
  const empty: PetUsageReportPayload = {
    type: 'usage-report',
    currency: 'USD',
    hours: [],
    days: [],
    recent24h: { total: 0, tokens: 0, turns: 0, currency: 'USD' },
    today: { total: 0, tokens: 0, turns: 0, currency: 'USD' },
    cacheHitRate: null,
  };
  try {
    if (!readIdeUsageStatsSetting().enabled) {
      return empty;
    }
    const events = readIdeUsageEvents();
    if (events.length === 0) {
      return empty;
    }
    const pricing = getPetSettingsStore().getSettings().pricing;
    const ctx = buildPeakContext(getPetSettingsStore().getSettings());
    const currency = ctx.currency;
    const now = Date.now();
    /** 小时桶（近 24 小时） */
    const hours = aggregateUsageByHour(events, now - 24 * 3600_000, now + 1, pricing, ctx);
    /** 日桶（近 7 天） */
    const days = aggregateUsageByDay(events, now - 7 * 24 * 3600_000, now + 1, pricing, ctx);
    /** 近 24 小时汇总（小时桶求和） */
    const recent24h = hours.reduce(
      (acc, b) => ({
        total: acc.total + b.total,
        tokens: acc.tokens + b.inputTokens + b.outputTokens + b.cacheReadTokens + b.cacheWriteTokens,
        turns: acc.turns + b.turnCount,
        currency,
      }),
      { total: 0, tokens: 0, turns: 0, currency: 'USD' as PriceCurrency },
    );
    // info 今日（北京）汇总：日桶取最后一天（聚合按北京日分桶，当天即最后一桶）
    const lastDay = days[days.length - 1];
    const today = lastDay
      ? {
          total: lastDay.total,
          tokens:
            lastDay.inputTokens + lastDay.outputTokens + lastDay.cacheReadTokens + lastDay.cacheWriteTokens,
          turns: lastDay.turnCount,
          currency,
        }
      : { total: 0, tokens: 0, turns: 0, currency };
    /** 缓存命中率（窗口内 prompt 侧口径） */
    let promptTotal = 0;
    let cacheReadTotal = 0;
    for (const b of hours) {
      promptTotal += b.inputTokens + b.cacheWriteTokens + b.cacheReadTokens;
      cacheReadTotal += b.cacheReadTokens;
    }
    const cacheHitRate = promptTotal > 0 ? cacheReadTotal / promptTotal : null;
    return { type: 'usage-report', currency, hours, days, recent24h, today, cacheHitRate };
  } catch (err) {
    aiLogger.warn(
      `[petIdeEventBridge] 用量报表构建失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return empty;
  }
};

/** 桥接器是否已启动 */
let started = false;

/** 轮询定时器 */
let pollTimer: ReturnType<typeof setInterval> | null = null;

/** 上一轮次的运行中线程集合 */
let prevRunningIds: string[] = [];

/** 本轮开工时间戳（收工时长口径：开工→全部收工） */
let workStartAt = 0;

/** 已提醒长任务的线程集合（轮次结束即清除） */
const longNotifiedThreads = new Set<string>();

/** 已提醒等待输入的线程集合（状态离开即清除） */
const waitingNotifiedThreads = new Set<string>();

/** 已提醒终态的子任务集合（离开活跃态提醒一次后记录） */
const settledSubTasks = new Set<string>();

/** 上一 tick 工作输出文本（打字机去重：文本无变化不重推） */
let prevWorkOutputText = '';

/** 文本截断 */
const truncate = (text: string, max: number): string => {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > max ? `${normalized.slice(0, max)}…` : normalized;
};

/** 桌宠窗口引用（主实例；由 routerWin/kkDesktop/win.ts 注册/注销） */
let petWindow: BrowserWindow | null = null;

/** 全部桌宠窗口提供者（多窗口广播；由窗口模块注入，避免循环依赖） */
let windowsProvider: (() => BrowserWindow[]) | null = null;

/** 注册桌宠窗口引用（创建时调用；传 null 注销；globalThis 跨 chunk 共享） */
export function registerPetWindow(win: BrowserWindow | null): void {
  petWindow = win;
  (globalThis as Record<string, unknown>)[PET_WINDOW_GLOBAL_KEY] = {
    get: () => (petWindow && !petWindow.isDestroyed() ? petWindow : null),
  };
}

/** 注入全部窗口提供者（多窗口广播；传 null 回退主实例窗口） */
export function setPetWindowsProvider(provider: (() => BrowserWindow[]) | null): void {
  windowsProvider = provider;
}

/** 跨 chunk 共享键（打包器代码分割下 win.ts 与 nodeServer handler 可能各持模块副本，经 globalThis 统一） */
const PET_WINDOW_GLOBAL_KEY = '__yunaPetWindow__';

/** 读取当前桌宠窗口（globalThis 优先，回退模块内引用） */
const readPetWindow = (): BrowserWindow | null => {
  const shared = (globalThis as Record<string, unknown>)[PET_WINDOW_GLOBAL_KEY];
  if (shared && typeof shared === 'object') {
    const win = (shared as { get?: () => BrowserWindow | null }).get;
    if (typeof win === 'function') {
      return win();
    }
  }
  return petWindow && !petWindow.isDestroyed() ? petWindow : null;
};

/** 读取需接收事件的存活窗口列表（provider 优先，回退主实例窗口） */
const readPetWindows = (): BrowserWindow[] => {
  const fromProvider = windowsProvider?.() ?? [];
  const alive = fromProvider.filter((win) => win && !win.isDestroyed());
  if (alive.length > 0) {
    return alive;
  }
  const primary = readPetWindow();
  return primary ? [primary] : [];
};

/** 推送事件到全部桌宠窗口（全局事件各实例各自反应） */
const pushEvent = (event: PetIdeEvent): void => {
  for (const win of readPetWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(PET_DESKTOP_EVENT_CHANNEL, event);
    }
  }
};

/** 推送语音设置变更（TTS 参数改动后桌宠重取引擎/音量自检） */
export function pushPetVoiceSettingsChanged(): void {
  pushEvent({ type: 'voice-settings-changed' });
}

/** 构建并推送用量报表（挂载首次拉取与看板打开刷新共用） */
export function pushUsageReport(): void {
  pushEvent(buildUsageReport());
}

/**
 * 推送桌宠下载通知
 * 系统通知由下载通知桥独立投递，此处只负责桌宠气泡与播报
 * @param payload 下载通知负载
 */
export function pushDownloadNotice(
  payload: Omit<PetDownloadNoticePayload, 'type'>,
): void {
  try {
    const settings = getPetSettingsStore().getSettings();
    if (!settings.downloadNotice || !settings.enabled) {
      return;
    }
    pushEvent({ type: 'download-notice', ...payload });
  } catch (err) {
    aiLogger.warn(
      `[petIdeEventBridge] 桌宠下载通知推送失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * 补发当前工作态给新打开的桌宠窗口：
 * 宠物启动晚于 IDE 会话时，轮询基线已吞掉首个 work-start 迁移，
 * 此处读取当前运行态直接补发，保证宠物启动即感知进行中任务。
 */
export function pushCurrentWorkState(): void {
  try {
    if (readPetWindows().length === 0) {
      return;
    }
    // info 桌宠自身对话/碎碎念线程（pet-desktop-*）不是 IDE 工作，不得补发工作态
    const runningIds = getIdeRunningTurnSummaries()
      .map((t) => t.threadId)
      .filter((threadId) => !isPetChatThreadId(threadId));
    if (runningIds.length === 0) {
      return;
    }
    pushEvent({
      type: 'work-start',
      threadId: runningIds[0],
      title: readThreadTitle(runningIds[0]),
    });
  } catch (err) {
    aiLogger.warn(
      `[petIdeEventBridge] 当前工作态补发失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** 读取线程标题（快照 threads 中查 title；查不到回退 threadId） */
const readThreadTitle = (threadId: string): string => {
  try {
    const thread = readSnapshot().threads.find((t) => t.id === threadId);
    return truncate(thread?.title ?? '', 40) || threadId;
  } catch {
    return threadId;
  }
};

/** 判断子任务是否已进入终态 */
const isSettledSubTask = (status: SubAgentSnapshotView['status']): boolean => {
  return status === 'completed' || status === 'failed' || status === 'stopped';
};

/** 把当前已终态子任务写入基线，避免桥接器启动时补发历史完成气泡 */
const seedSettledSubTasks = (): void => {
  try {
    const agentSessions = readSnapshot().agentSessions;
    for (const threadId of Object.keys(agentSessions)) {
      for (const view of listSubAgentSnapshotViews(threadId)) {
        if (isSettledSubTask(view.status)) {
          settledSubTasks.add(view.id);
        }
      }
    }
  } catch (err) {
    aiLogger.warn(
      `[petIdeEventBridge] 子任务基线初始化失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
};

/** 轮询一次运行态并计算事件 */
const pollOnce = (): void => {
  try {
    // info 单 tick 内快照只读一次，运行轮摘要只取一次（防重复读取）
    // info 剔除桌宠自身对话/碎碎念线程：其 LLM 轮次不是 IDE 工作，否则会触发工作动画并用
    // info 工作输出/收工对话覆盖碎碎念/对话气泡
    const runningTurns = getIdeRunningTurnSummaries().filter(
      (turn) => !isPetChatThreadId(turn.threadId),
    );
    const runningIds = runningTurns.map((t) => t.threadId);

    // info 无桌宠窗口时仅维护状态基线，不做快照读取与推送
    if (readPetWindows().length === 0) {
      prevRunningIds = runningIds;
      return;
    }

    const now = Date.now();

    // info 开工：运行线程由空转为非空（聚合语义：任一会话开始即开工，只播一次）
    if (prevRunningIds.length === 0 && runningIds.length > 0) {
      longNotifiedThreads.clear();
      waitingNotifiedThreads.clear();
      workStartAt = now;
      pushEvent({
        type: 'work-start',
        threadId: runningIds[0],
        title: readThreadTitle(runningIds[0]),
      });
    }

    // info 收工：运行线程由非空转为空（全部会话结束才收工；结果取最后收工线程）
    if (prevRunningIds.length > 0 && runningIds.length === 0) {
      const agentSessions = readSnapshot().agentSessions;
      let lastEntry: (typeof agentSessions)[string] | null = null;
      let lastThreadId = prevRunningIds[0];
      for (const threadId of prevRunningIds) {
        const entry = agentSessions[threadId];
        if (entry && (!lastEntry || entry.updatedAt > lastEntry.updatedAt)) {
          lastEntry = entry;
          lastThreadId = threadId;
        }
      }
      const durationMs =
        workStartAt > 0
          ? Math.max(0, now - workStartAt)
          : lastEntry
            ? Math.max(0, lastEntry.updatedAt - lastEntry.startedAt)
            : 0;
      // info 用量聚合窗口：开工→收工；开工时间缺失时回退本轮收工线程自身 startedAt
      const usageFromMs =
        workStartAt > 0
          ? workStartAt
          : lastEntry
            ? lastEntry.startedAt
            : Math.max(0, now - durationMs);
      const threadUsage = buildThreadUsage(lastThreadId, usageFromMs, now + 1);
      workStartAt = 0;
      longNotifiedThreads.clear();
      /** 收工标题（系统通知与桌宠气泡共用） */
      const workEndTitle = readThreadTitle(lastThreadId);
      /** 收工结果摘要（系统通知与桌宠气泡共用） */
      const workEndSummary = truncate(lastEntry?.lastResultSummary ?? '', 120);
      pushEvent({
        type: 'work-end',
        threadId: lastThreadId,
        title: workEndTitle,
        durationMs,
        ok: lastEntry ? lastEntry.status === 'completed' : true,
        resultSummary: workEndSummary,
        usage: threadUsage,
      });
      // info 系统通知（总开关/前台免打扰门禁在通知服务内判定）
      if (!isPetChatThreadId(lastThreadId)) {
        notifyPetWorkEnd({
          title: workEndTitle,
          body: workEndSummary,
          threadId: lastThreadId,
          ok: lastEntry ? lastEntry.status === 'completed' : true,
        });
      }
      // info 用量统计启用时随收工推送报表（看板数据源）
      if (readIdeUsageStatsSetting().enabled) {
        pushEvent(buildUsageReport());
      }
    }

    // info 长任务提醒：任一运行轮超过阈值且未提醒过
    for (const summary of runningTurns) {
      const durationMs = now - summary.startedAt;
      if (durationMs >= LONG_WORK_THRESHOLD_MS && !longNotifiedThreads.has(summary.threadId)) {
        longNotifiedThreads.add(summary.threadId);
        pushEvent({
          type: 'work-long',
          threadId: summary.threadId,
          title: readThreadTitle(summary.threadId),
          durationMs,
        });
      }
    }

    // info 等待输入提醒：会话进入 waiting_input 且未提醒过
    if (runningIds.length > 0 || waitingNotifiedThreads.size > 0) {
      const agentSessions = readSnapshot().agentSessions;
      for (const [threadId, entry] of Object.entries(agentSessions)) {
        // info 桌宠自身对话/碎碎念线程不视为等待 IDE 输入
        if (isPetChatThreadId(threadId)) {
          continue;
        }
        if (entry.status !== 'waiting_input') {
          waitingNotifiedThreads.delete(threadId);
          continue;
        }
        if (waitingNotifiedThreads.has(threadId)) {
          continue;
        }
        waitingNotifiedThreads.add(threadId);
        /** 等待输入标题（系统通知与桌宠气泡共用） */
        const waitingTitle = readThreadTitle(threadId);
        /** 等待输入摘要（系统通知与桌宠气泡共用） */
        const waitingSummary = truncate(entry.lastInputSummary, 80);
        pushEvent({
          type: 'waiting-input',
          threadId,
          title: waitingTitle,
          inputSummary: waitingSummary,
        });
        // info 系统通知（总开关/前台免打扰门禁在通知服务内判定）
        if (!isPetChatThreadId(threadId)) {
          notifyPetWaitingInput({
            title: waitingTitle,
            body: waitingSummary,
            threadId,
          });
        }
      }
    }

    // info 工作输出打字机：取任一运行线程的最近 assistant 输出尾部（文本变化才推）
    if (runningIds.length > 0) {
      const agentSessions = readSnapshot().agentSessions;
      let latestText = '';
      for (const threadId of runningIds) {
        const entry = agentSessions[threadId];
        const text = entry?.lastOutputSummary ?? '';
        if (text.length > latestText.length) {
          latestText = text;
        }
      }
      if (latestText && latestText !== prevWorkOutputText) {
        prevWorkOutputText = latestText;
        pushEvent({
          type: 'work-output',
          threadId: runningIds[0],
          text: truncate(latestText, 120),
        });
      }
    } else {
      prevWorkOutputText = '';
    }

    // info 子任务终态提醒：遍历快照会话线程的子任务视图，进入终态且未提醒过则推送
    try {
      const agentSessions = readSnapshot().agentSessions;
      for (const threadId of Object.keys(agentSessions)) {
        // info 桌宠自身对话/碎碎念线程不产生子任务完成气泡
        if (isPetChatThreadId(threadId)) {
          continue;
        }
        const views = listSubAgentSnapshotViews(threadId);
        for (const view of views) {
          if (!isSettledSubTask(view.status) || settledSubTasks.has(view.id)) {
            continue;
          }
          settledSubTasks.add(view.id);
          pushEvent({
            type: 'subtask-settled',
            taskId: view.id,
            threadId,
            title: truncate(view.title, 40),
            ok: view.status === 'completed',
            durationMs: Math.max(0, view.updatedAt - view.startedAt),
            resultSummary: truncate(
              view.lastResultSummary || view.lastOutputSummary,
              120,
            ),
            usage: buildThreadUsage(
              threadId,
              view.startedAt,
              view.updatedAt + 1,
            ),
          });
        }
      }
      // info 终态 id 仅占极小内存，长期保留以阻止历史任务重放；清空会导致旧气泡再次弹出
    } catch (subErr) {
      aiLogger.warn(
        `[petIdeEventBridge] 子任务轮询失败: ${subErr instanceof Error ? subErr.message : String(subErr)}`,
      );
    }

    prevRunningIds = runningIds;
  } catch (err) {
    aiLogger.warn(
      `[petIdeEventBridge] 轮询失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
};

/** 启动桥接器（幂等） */
export function initPetIdeEventBridge(): void {
  if (started) {
    return;
  }
  started = true;
  // info 基线同样剔除桌宠自身对话线程，避免其收尾被误判为「收工」
  prevRunningIds = getIdeRunningTurnSummaries()
    .map((t) => t.threadId)
    .filter((threadId) => !isPetChatThreadId(threadId));
  // info 先把历史终态子任务写入基线，避免 IDE 刚启动就补发旧完成气泡
  seedSettledSubTasks();
  pollTimer = setInterval(pollOnce, POLL_INTERVAL_MS);
  // info 挂载深度联动订阅（工具级/交互门/里程碑事件直推；共享 pushEvent 通道）
  initPetDeepBridge(pushEvent);
  aiLogger.info('[petIdeEventBridge] 已启动（1s 轮询 ide 运行态 + 深度联动订阅）');
}

/** 停止桥接器（供测试与优雅退出使用） */
export function destroyPetIdeEventBridge(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  started = false;
  prevRunningIds = [];
  workStartAt = 0;
  prevWorkOutputText = '';
  longNotifiedThreads.clear();
  waitingNotifiedThreads.clear();
  settledSubTasks.clear();
}

/** 推送最新设置快照到桌宠窗口（设置页更新后即时生效；携带已扫描素材包供实例消费） */
export function pushPetSettingsSnapshot(): void {
  try {
    /** 快照负载（附加 packs：渲染层按实例 packRoot 消费动画清单与素材 URL） */
    const snapshot = getPetSettingsStore().buildSnapshot();
    try {
      // info 双轨扫描（内置 + userData）；失败仅降级为不携带 packs，不阻断设置推送
      snapshot.packs = scanPetPacks(
        `${app.getPath('userData')}/pet`,
        resolvePetBuiltinAssetsRoot(),
      ).packs;
    } catch {
      // 扫描失败时快照缺省 packs 字段，渲染层回落内置动画表
    }
    pushEvent(snapshot);
  } catch (err) {
    aiLogger.warn(
      `[petIdeEventBridge] 设置快照推送失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
