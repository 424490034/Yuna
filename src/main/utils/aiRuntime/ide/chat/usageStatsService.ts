/**
 * usageStatsService — IDE 用量统计 Service 层
 * 统一持有用量存储（tokenEvents + agentLineByDay 同承载，单实例 read-modify-write 防双实例互踩），
 * 供轮次统计与写文件统计两路调用。
 * - 设置关闭（enabled=false）：全链短路，写入直接丢弃（statsDir=null）
 * - 配置 dataDir：读写 <dataDir>/usage-stats.json 文件
 * - 未配置 dataDir：回落 electron-store（ide-yuna-usage）
 */

import fs from 'node:fs';
import path from 'node:path';

import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import {
  applyAgentLineDelta,
  localDateKey,
  type AgentLineByDay,
} from './usageStatsCore';
import { PersistCadence } from './persistCadenceCore';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import { createUsageLedger } from './usageLedgerCore';
import { notifyUsageStatsChanged } from '../stats/usageStatsPush';
import {
  classifyUsageEventKind,
  isUsageEventFailed,
  normalizeAgentTypeValue,
  resolveAgentType,
  type AgentType,
} from '../stats/usageEventClassCore';
import { purgeSessionStats } from '../stats/sessionStatsPurgeCore';
import type { UsageEventFacts } from '../stats/usageRollupCore';
import { buildUsageErrorFields } from './usageErrorCore';
import {
  EMPTY_ROLLUP_STATE,
  markRollupHourDirty,
  normalizeRollupState,
  readUsageRange,
  rebuildDirtyRollups,
  type UsageRollupState,
  type UsageRangeRead,
} from '../stats/usageRollupStore';
// info 持久用量账本：文件存储模式下按调用逐条追加，支持按模型/用途聚合查询
import {
  appendUsageJournalRecord,
  clearUsageJournal,
  flushUsageJournal,
  readUsageJournalAggregate,
  readUsageJournalAggregateRange,
  usageJournalFileOf,
} from '../stats/usageJournalService';
import type { UsageJournalRecord } from '../stats/usageJournalCore';
import type { ToolApprovalRecord } from '../stats/toolApprovalMergeCore';
import {
  aggregateSideChannels,
  type UsageJournalAggregate,
  type UsageJournalSideChannelRow,
} from '../stats/usageJournalAggregate';
// info 逐轮上下文/缓存指标：与压缩侧共用同一构造与聚合口径（回读不重算）
import {
  aggregateTurnContextMetrics,
  buildTurnContextMetrics,
  type TurnContextMetricSample,
  type TurnContextMetricsAggregate,
} from './contextReportCore';

/** 用量事件用途分类（缺省轮次；cache-warm=缓存预热；turn-error=失败/中止轮；subagent=子代理轮；team=团队轮；title=标题副调用；step=轮内副调用；background=后台任务） */
export type IdeUsagePurpose =
  | 'turn'
  | 'cache-warm'
  | 'turn-error'
  | 'subagent'
  | 'team'
  | 'title'
  | 'step'
  | 'background'
  | 'local-gateway';

/** Token 用量事件（形状与渲染端 UsageStatsTokenEvent 一致） */
export interface IdeUsageEvent {
  at: number;
  modelId: string;
  /** 运行时 provider key（与模型计价配置的 providerId 同口径；旧事件可缺省） */
  providerId?: string;
  /** 模型 api 名（判定类模型识别用；旧事件可缺省） */
  api?: string;
  /** 会话线程 id（逐会话缓存效果聚合键；warm 事件为 cache-warm 目的标记） */
  threadId?: string;
  input?: number;
  output?: number;
  cacheRead?: number;
  /** 缓存写入 token 数（Anthropic cache_creation_input_tokens 经 AI SDK inputTokenDetails 映射） */
  cacheWrite?: number;
  /** 本轮发送上下文占用（token；仅 turn 事件，轮内指标回读用） */
  contextTokens?: number;
  /** 上下文窗口（token；仅 turn 事件） */
  contextWindow?: number;
  /** 压缩动作（仅 turn 事件；缺省表示未压缩） */
  compactLevel?: 'none' | 'budget' | 'summary' | 'fallback';
  /** 压缩前上下文（发生压缩时） */
  preCompactTokens?: number;
  /** 压缩后上下文（发生压缩时） */
  postCompactTokens?: number;
  /** 对话模式（agent/plan/team 等，渲染端 Mode 列展示用） */
  mode?: string;
  /** 事件目的（缺省轮次；cache-warm=缓存预热请求；turn-error=失败/中止轮已消耗用量落账；subagent=子代理轮流量按父线程归集；team=团队轮流量按父线程归集） */
  purpose?: IdeUsagePurpose;
  /** 后台任务标记（与用途正交；为真时统计归类为 background，仍按父线程归集） */
  background?: boolean;
  /** 逻辑用量去重键（同一次结算重试/补账只入账一次；旧事件缺省） */
  usageKey?: string;
  /** 失败时的 provider 错误消息（截断后；成功事件缺省） */
  errorMessage?: string;
  /** 失败时的 provider HTTP 状态码（有则记录） */
  errorStatus?: number;
  /** 失败时的 provider 错误码（有则记录） */
  errorCode?: string;
  /** 本地模型网关 id（本地网关调用事件） */
  gatewayId?: string;
  /** 本地模型网关展示名（本地网关调用事件） */
  gatewayName?: string;
  /** AI credits 纳额度（缺失=未知，显式 0 有效；NULL≠0） */
  aiuNano?: number;
  /** 代理来源维度（main/subagent/advisor；旧事件缺省，按用途映射） */
  agentType?: AgentType;
}

/** 用量事件保留上限（超出淘汰最旧） */
// info 事件滚动上限（覆盖 62 天保留期，降低淘汰导致的 rollup 与统计失真）；仅模块内使用，不导出
const MAX_USAGE_EVENTS = 40000;

// info 事件裁剪余量：超过「上限+余量」才整表裁剪一次，使逐条追加摊还成本为 O(1)
const USAGE_EVENT_TRIM_SLACK = 4096;

/** 用量去重账本（按 usageKey 去重；容量与事件上限同量级，防无界增长） */
const usageEventLedger = createUsageLedger({ maxKeys: MAX_USAGE_EVENTS });

/** 用量保留天数（62 天裁剪；覆盖自然月与 30 天统计区间） */
const USAGE_RETENTION_DAYS = 62;

/** 用量统计 electron-store（与 ideChatService 拆分实例，避免交叉写覆盖） */
const usageStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-usage',
});

/** IDE 设置存储实例（与 settingsRpc/ideChatService 共享进程级单例，读取 usageStats 域） */
const ideSettingsReader = getIdeYunaSettingsStore();

/** 用量快照形状（tokenEvents + agentLineByDay + 小时 rollup 状态） */
interface UsageStoreShape {
  tokenEvents: IdeUsageEvent[];
  agentLineByDay: AgentLineByDay;
  /** 小时 rollup 持久化状态 */
  rollupState?: UsageRollupState;
}

/** 快照中读取/初始化 rollup 状态 */
function rollupStateOf(shape: UsageStoreShape): UsageRollupState {
  return normalizeRollupState(shape.rollupState ?? EMPTY_ROLLUP_STATE);
}

/**
 * 原地追加一条用量事件（写路径 O(1)，不复制整表）
 *
 * 只有累计超过「上限+余量」时才整体裁剪一次，摊还逐条写入成本；
 * 读取侧仍按上限截断，保证语义与逐条裁剪一致。
 *
 * @param events 目标事件数组（原地修改）
 * @param event 待追加事件
 * @param limits 上限与余量（缺省模块口径；测试可注入小值）
 */
export function appendUsageEventInPlace(
  events: IdeUsageEvent[],
  event: IdeUsageEvent,
  limits: { maxEvents: number; slack: number } = {
    maxEvents: MAX_USAGE_EVENTS,
    slack: USAGE_EVENT_TRIM_SLACK,
  },
): void {
  events.push(event);
  if (events.length > limits.maxEvents + limits.slack) {
    events.splice(0, events.length - limits.maxEvents);
  }
}

/**
 * 按保留窗口裁剪事件并截断到上限（落盘前调用）
 *
 * @param events 原始事件
 * @param cutoff 保留窗口起点（含）
 * @returns 裁剪后事件
 */
function pruneUsageEvents(events: IdeUsageEvent[], cutoff: number): IdeUsageEvent[] {
  return events
    .filter((event) => typeof event.at !== 'number' || event.at >= cutoff)
    .slice(-MAX_USAGE_EVENTS);
}

/** 用量事件 → rollup 事件事实 */
function toRollupEvent(event: IdeUsageEvent): UsageEventFacts {
  return {
    at: event.at,
    input: event.input,
    output: event.output,
    cacheRead: event.cacheRead,
    cacheWrite: event.cacheWrite,
    // info 失败轮以 purpose=turn-error 落账（不携带 errorMessage），失败计数须同口径并入
    failed: isUsageEventFailed(event),
    aiuNano: event.aiuNano,
    agentType: resolveAgentType(event),
  };
}

/** 用量事件 → 持久账本记录（按调用保留模型/用量/错误） */
function toUsageJournalRecord(event: IdeUsageEvent): UsageJournalRecord {
  const record: UsageJournalRecord = { at: event.at, modelId: event.modelId };
  if (event.providerId) record.providerId = event.providerId;
  if (event.api) record.api = event.api;
  if (event.threadId) record.threadId = event.threadId;
  if (event.purpose) record.purpose = event.purpose;
  if (event.usageKey) {
    record.usageKey = event.usageKey;
    record.callId = event.usageKey;
  }
  if (event.input !== undefined) record.input = event.input;
  if (event.output !== undefined) record.output = event.output;
  if (event.cacheRead !== undefined) record.cacheRead = event.cacheRead;
  if (event.cacheWrite !== undefined) record.cacheWrite = event.cacheWrite;
  // info aiuNano 显式 0 为有效值，缺失/非法不产生键（NULL≠0）
  if (event.aiuNano !== undefined && Number.isFinite(event.aiuNano) && event.aiuNano >= 0) {
    record.aiuNano = event.aiuNano;
  }
  if (event.errorMessage) {
    record.failed = true;
    record.errorMessage = event.errorMessage;
  }
  // info 失败/中止轮以 purpose=turn-error 落账（通常无 errorMessage）：显式标记失败，
  // info 否则账本与 rollup 的 failed 恒为 0（主轮失败被漏报）
  if (isUsageEventFailed(event)) record.failed = true;
  // info 代理来源按现有事件来源映射，主代理缺省不写以保持旧记录字节形状
  const agentType = resolveAgentType(event);
  if (agentType !== 'main') {
    record.agentType = agentType;
  }
  // info 旧事件携带非规范原始文本时保留用于诊断
  if (event.agentType !== undefined) {
    const rawAgentType = normalizeAgentTypeValue(event.agentType).raw;
    if (rawAgentType) record.agentTypeRaw = rawAgentType;
  }
  return record;
}

/** 读取用量统计设置（settings.usageStats；与 ideChatService readIdeUsageStatsSetting 同语义，避免反向依赖） */
function readLocalUsageSetting(): { enabled: boolean; dataDir: string } {
  const snapshot = ideSettingsReader.get(
    StoreStorageKey.IdeYunaSettingsStore,
  ) as { usageStats?: { enabled?: unknown; dataDir?: unknown } } | undefined;
  const usage = snapshot?.usageStats;
  return {
    enabled: usage?.enabled === true,
    dataDir: typeof usage?.dataDir === 'string' ? usage.dataDir : '',
  };
}

/** 设置读取源（测试可注入替代源；生产恒用 readLocalUsageSetting） */
let settingReader = readLocalUsageSetting;

/** 测试钩子：替换设置读取源（返回 null 恢复默认） */
export function overrideUsageSettingReaderForTest(
  reader: (() => { enabled: boolean; dataDir: string }) | null,
): void {
  settingReader = reader ?? readLocalUsageSetting;
}

/** 存储目标解析结果 */
type UsageStorageTarget =
  | { mode: 'disabled' }
  | { mode: 'file'; file: string }
  | { mode: 'store' };

/**
 * 解析当前存储目标：
 * 关闭 → disabled（写入短路）；配置 dataDir → 文件；否则 → electron-store
 */
function resolveStorageTarget(): UsageStorageTarget {
  const setting = settingReader();
  if (!setting.enabled) {
    return { mode: 'disabled' };
  }
  const dataDir = setting.dataDir.trim();
  if (dataDir) {
    return { mode: 'file', file: path.join(dataDir, 'usage-stats.json') };
  }
  return { mode: 'store' };
}

/** 存储目标稳定键（用于快照缓存命中判定） */
function storageTargetKey(target: UsageStorageTarget): string {
  return target.mode === 'file' ? `file:${target.file}` : target.mode;
}

/** 快照磁盘读取次数（写放大回归观测点；测试用） */
let usageSnapshotDiskReadCount = 0;

/** 最近一次读取/写入的快照缓存（同目标内复用，避免每次写前整文件重读） */
let cachedShape: UsageStoreShape | null = null;

/** 快照缓存对应的存储目标键 */
let cachedTargetKey: string | null = null;

/**
 * 读取快照磁盘加载次数（测试观测读放大用）
 *
 * @returns 累计磁盘读取次数
 */
export function getUsageSnapshotDiskReadCountForTest(): number {
  return usageSnapshotDiskReadCount;
}

/** 从磁盘文件读取快照（失败/缺省兜底空形状） */
function readShapeFromFile(file: string): UsageStoreShape {
  usageSnapshotDiskReadCount += 1;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<UsageStoreShape>;
    return {
      tokenEvents: Array.isArray(raw?.tokenEvents) ? (raw.tokenEvents as IdeUsageEvent[]) : [],
      agentLineByDay: raw?.agentLineByDay && typeof raw.agentLineByDay === 'object'
        ? (raw.agentLineByDay as AgentLineByDay)
        : {},
      rollupState: normalizeRollupState(raw?.rollupState as Partial<UsageRollupState> | undefined),
    };
  } catch {
    return { tokenEvents: [], agentLineByDay: {}, rollupState: EMPTY_ROLLUP_STATE };
  }
}

/** 写快照到磁盘文件（原子写：tmp + rename；失败静默不阻塞统计消费方） */
function writeShapeToFile(file: string, shape: UsageStoreShape): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(shape), 'utf8');
    fs.renameSync(tmp, file);
  } catch {
    /* 统计落盘失败静默（非关键数据） */
  }
}

/** 读取全量快照（按存储目标分发；有待落盘快照时优先返回——比磁盘/存储新鲜） */
function readUsageSnapshot(): UsageStoreShape {
  const target = resolveStorageTarget();
  if (target.mode === 'disabled') {
    return { tokenEvents: [], agentLineByDay: {}, rollupState: EMPTY_ROLLUP_STATE };
  }
  if (pendingShape) {
    return pendingShape;
  }
  // info 同目标复用最近快照，避免每次标脏/落盘前整文件重读；目标切换由缓存键失效
  const targetKey = storageTargetKey(target);
  if (cachedShape && cachedTargetKey === targetKey) {
    return cachedShape;
  }
  let shape: UsageStoreShape;
  if (target.mode === 'file') {
    shape = readShapeFromFile(target.file);
  } else {
    usageSnapshotDiskReadCount += 1;
    const raw = usageStore.get(StoreStorageKey.IdeYunaUsageStore) as
      | Partial<UsageStoreShape>
      | undefined;
    shape = {
      tokenEvents: Array.isArray(raw?.tokenEvents) ? (raw.tokenEvents as IdeUsageEvent[]) : [],
      agentLineByDay: raw?.agentLineByDay && typeof raw.agentLineByDay === 'object'
        ? (raw.agentLineByDay as AgentLineByDay)
        : {},
      rollupState: normalizeRollupState(raw?.rollupState),
    };
  }
  cachedShape = shape;
  cachedTargetKey = targetKey;
  return shape;
}

/** 写入全量快照（按存储目标分发；disabled 直接丢弃） */
function writeUsageSnapshot(shape: UsageStoreShape): void {
  const target = resolveStorageTarget();
  if (target.mode === 'disabled') {
    return;
  }
  // info 落盘对象即最新快照，同步刷新缓存（写失败也在内存中保留最新值，下次继续重试）
  cachedShape = shape;
  cachedTargetKey = storageTargetKey(target);
  if (target.mode === 'file') {
    writeShapeToFile(target.file, shape);
    return;
  }
  usageStore.set(
    StoreStorageKey.IdeYunaUsageStore,
    shape as unknown as Record<string, unknown>,
  );
}

/** 待落盘快照（标脏后暂存，节奏控制到期统一写入；读取侧叠加保证读写一致） */
let pendingShape: UsageStoreShape | null = null;

/** 持久化节奏控制器：2s 防抖合并高频写入，15s 最大脏龄保证最迟刷新（统计为非关键数据，短暂窗口可接受） */
const usagePersistCadence = new PersistCadence({
  debounceMs: 2000,
  maxDirtyAgeMs: 15_000,
  flush: () => {
    const shape = pendingShape;
    pendingShape = null;
    if (shape) {
      // info 落盘前统一裁剪保留窗口与上限，再按原始事件重建脏小时 rollup
      shape.tokenEvents = pruneUsageEvents(shape.tokenEvents, retentionCutoffMs());
      shape.rollupState = rebuildDirtyRollups(
        rollupStateOf(shape),
        shape.tokenEvents.map(toRollupEvent),
      );
      writeUsageSnapshot(shape);
    }
  },
});

/** 保留窗口起点（30 天前零点） */
function retentionCutoffMs(): number {
  return Date.now() - USAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000;
}

/** 读取全部 Token 用量事件（按时间升序；30 天外旧事件淘汰） */
export function readIdeUsageEvents(): IdeUsageEvent[] {
  const cutoff = retentionCutoffMs();
  const events = readUsageSnapshot().tokenEvents.filter(
    (e): e is IdeUsageEvent =>
      Boolean(e) && typeof e.at === 'number' && e.at >= cutoff,
  );
  // info 排序后按上限取最新，兼容滞留在内存中的超上限余量
  return events.sort((a, b) => a.at - b.at).slice(-MAX_USAGE_EVENTS);
}

/** 逐会话缓存效果指标（turn 事件聚合；hitRate=cacheRead/input，warm 事件单列） */
export interface ThreadCacheMetrics {
  /** 轮次请求数 */
  turns: number;
  /** 输入总量（AI SDK inputTokens 含 cache，作命中率分母） */
  inputTokens: number;
  /** 缓存读取 token（命中量） */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
  /** 主会话命中率（%）= cacheReadTokens / inputTokens；无输入 null */
  hitRate: number | null;
  /** 子代理轮次请求数（单列，不计入主会话命中率；不含后台任务） */
  subagentTurns: number;
  /** 子代理输入总量 */
  subagentInputTokens: number;
  /** 子代理缓存读取 token */
  subagentCacheReadTokens: number;
  /** 子代理命中率（%）；无输入 null */
  subagentHitRate: number | null;
  /** 后台任务轮次请求数（单列，与子代理同口径但可区分） */
  backgroundTurns: number;
  /** 后台任务输入总量 */
  backgroundInputTokens: number;
  /** 后台任务缓存读取 token */
  backgroundCacheReadTokens: number;
  /** 后台任务命中率（%）；无输入 null */
  backgroundHitRate: number | null;
  /** 团队轮次请求数（单列，不计入主会话命中率） */
  teamTurns: number;
  /** 团队轮输入总量 */
  teamInputTokens: number;
  /** 团队轮缓存读取 token */
  teamCacheReadTokens: number;
  /** 团队轮命中率（%）；无输入 null */
  teamHitRate: number | null;
  /** 预热请求数 */
  warmRequests: number;
  /** 预热命中缓存读取 token */
  warmCacheReadTokens: number;
}

/**
 * 逐会话缓存效果聚合（纯函数；按 threadId 过滤 turn/warm 事件；用于核对 90-95% 命中率目标）。
 * turn-error（失败/中止轮）不计入：失败遥测的 partial 用量非完整轮次样本，混入会污染命中率口径；
 * subagent（子代理轮）单列：子代理 system/历史与主轮不同，混入会系统性拉低主会话命中率。
 * @param events 用量事件
 * @param threadId 线程 id
 * @returns 缓存指标
 */
export function aggregateThreadCacheMetrics(
  events: readonly IdeUsageEvent[],
  threadId: string,
): ThreadCacheMetrics {
  let turns = 0;
  let inputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let subagentTurns = 0;
  let subagentInputTokens = 0;
  let subagentCacheReadTokens = 0;
  let backgroundTurns = 0;
  let backgroundInputTokens = 0;
  let backgroundCacheReadTokens = 0;
  let teamTurns = 0;
  let teamInputTokens = 0;
  let teamCacheReadTokens = 0;
  let warmRequests = 0;
  let warmCacheReadTokens = 0;
  for (const event of events) {
    if (event.threadId !== threadId) continue;
    // info 分类口径与成本看板同口径：step 副调用不入主轮样本，background 与 subagent 分列
    const kind = classifyUsageEventKind(event);
    if (event.purpose === 'cache-warm') {
      // info 失败预热无缓存命中样本，不进入预热请求与命中量口径
      if (event.errorMessage) {
        continue;
      }
      warmRequests += 1;
      warmCacheReadTokens += event.cacheRead ?? 0;
      continue;
    }
    // info 失败/中止轮事件仅作失败遥测，不入缓存效果样本
    if (event.purpose === 'turn-error') {
      continue;
    }
    // info 轮内/轮旁副调用（标题等）单列，不计入主会话轮次
    if (kind === 'step') {
      continue;
    }
    // info 后台任务单列统计（与前台子代理可区分，均不污染主会话命中率）
    if (kind === 'background') {
      backgroundTurns += 1;
      backgroundInputTokens += event.input ?? 0;
      backgroundCacheReadTokens += event.cacheRead ?? 0;
      continue;
    }
    // info 子代理轮单列统计（不污染主会话命中率）
    if (kind === 'subagent') {
      // info 团队轮与普通子代理继续分列（团队口径既有 UI 依赖）
      if (event.purpose === 'team') {
        teamTurns += 1;
        teamInputTokens += event.input ?? 0;
        teamCacheReadTokens += event.cacheRead ?? 0;
        continue;
      }
      subagentTurns += 1;
      subagentInputTokens += event.input ?? 0;
      subagentCacheReadTokens += event.cacheRead ?? 0;
      continue;
    }
    turns += 1;
    inputTokens += event.input ?? 0;
    cacheReadTokens += event.cacheRead ?? 0;
    cacheWriteTokens += event.cacheWrite ?? 0;
  }
  return {
    turns,
    inputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    hitRate: inputTokens > 0 ? Math.round((cacheReadTokens / inputTokens) * 10000) / 100 : null,
    subagentTurns,
    subagentInputTokens,
    subagentCacheReadTokens,
    subagentHitRate:
      subagentInputTokens > 0
        ? Math.round((subagentCacheReadTokens / subagentInputTokens) * 10000) / 100
        : null,
    backgroundTurns,
    backgroundInputTokens,
    backgroundCacheReadTokens,
    backgroundHitRate:
      backgroundInputTokens > 0
        ? Math.round((backgroundCacheReadTokens / backgroundInputTokens) * 10000) / 100
        : null,
    teamTurns,
    teamInputTokens,
    teamCacheReadTokens,
    teamHitRate:
      teamInputTokens > 0
        ? Math.round((teamCacheReadTokens / teamInputTokens) * 10000) / 100
        : null,
    warmRequests,
    warmCacheReadTokens,
  };
}

/**
 * 逐会话缓存效果聚合（读取全部事件后过滤）。
 * @param threadId 线程 id
 * @returns 缓存指标
 */
export function computeThreadCacheMetrics(threadId: string): ThreadCacheMetrics {
  return aggregateThreadCacheMetrics(readIdeUsageEvents(), threadId);
}

/**
 * 逐会话上下文指标聚合（回读口径：从轮次事件重建，不重算 token）
 *
 * 仅消费主会话成功轮（purpose 缺省或 turn）：预热、失败轮与子代理轮不混入主会话样本。
 *
 * @param threadId 线程 id
 * @returns 上下文指标聚合
 */
export function readThreadTurnContextMetrics(
  threadId: string,
): TurnContextMetricsAggregate {
  const samples: TurnContextMetricSample[] = [];
  for (const event of readIdeUsageEvents()) {
    if (event.threadId !== threadId) {
      continue;
    }
    if (event.purpose !== undefined && event.purpose !== 'turn') {
      continue;
    }
    if (event.contextTokens === undefined && event.contextWindow === undefined) {
      continue;
    }
    // info 与记录侧同构造：占比、压缩前后口径不在回读路径二次实现
    const metrics = buildTurnContextMetrics({
      usage: {
        inputTokens: event.input ?? 0,
        outputTokens: event.output ?? 0,
        cacheReadTokens: event.cacheRead ?? 0,
        cacheWriteTokens: event.cacheWrite ?? 0,
      },
      contextUsedTokens: event.contextTokens ?? 0,
      contextWindowTokens: event.contextWindow ?? 0,
      ...(event.preCompactTokens !== undefined
        ? { preCompactTokens: event.preCompactTokens }
        : {}),
      ...(event.compactLevel ? { compactionLevel: event.compactLevel } : {}),
    });
    samples.push({ at: event.at, ...metrics });
  }
  return aggregateTurnContextMetrics(samples);
}

/**
 * 追加一条 Token 用量事件（超额淘汰最旧 + 30 天保留窗口；节奏控制延迟落盘）
 *
 * 带 usageKey 的事件按逻辑用量去重：同键重复提交（重试/补账重入）不再入账。
 */
export function recordUsageEvent(event: IdeUsageEvent): void {
  const target = resolveStorageTarget();
  if (target.mode === 'disabled') {
    return;
  }
  if (event.usageKey && !usageEventLedger.claim(event.usageKey)) {
    return;
  }
  const cutoff = retentionCutoffMs();
  const shape = readUsageSnapshot();
  // info 保留窗口内（或时间戳非法）才追加；避免旧事件常驻内存，逐条追加为摊还 O(1)
  if (typeof event.at !== 'number' || event.at >= cutoff) {
    appendUsageEventInPlace(shape.tokenEvents, event);
  }
  // info 当前小时标脏：查询侧即使在落盘前也能回扫原始行拿到精确值
  shape.rollupState = markRollupHourDirty(rollupStateOf(shape), event.at);
  pendingShape = shape;
  usagePersistCadence.schedule();
  // info 文件存储模式：保留窗口内的事件按调用追加持久账本（fire-and-forget，失败不影响统计主链路）
  if (target.mode === 'file' && event.at >= cutoff) {
    appendUsageJournalRecord(usageJournalFileOf(target.file), toUsageJournalRecord(event));
  }
  // info 用量数据变更：请求版本递增（节流合并后广播给渲染层）
  notifyUsageStatsChanged();
}

/**
 * 记录一条工具审批审计片段（写入持久账本 toolApprovals，按主键跨批次合并）。
 *
 * 仅文件存储模式落账本；审批记录不参与用量合计（entryKind=approval），
 * 读取侧由账本聚合合并为审批视图，不污染 token/成本口径。
 *
 * @param input 片段时刻与审批记录
 */
export function recordToolApprovalUsageFragment(input: {
  /** 审批事件时刻（epoch ms） */
  at: number;
  /** 审批增量片段 */
  record: ToolApprovalRecord;
}): void {
  const target = resolveStorageTarget();
  if (target.mode !== 'file') {
    return;
  }
  if (!Number.isFinite(input.at)) {
    return;
  }
  appendUsageJournalRecord(usageJournalFileOf(target.file), {
    at: input.at,
    modelId: 'tool-approval',
    entryKind: 'approval',
    toolApprovals: [input.record],
  });
}

/**
 * 清理被删除会话的全部用量事件（含子代理/后台/团队归集事件）。
 *
 * 删除成功后调用：事件移除、受影响小时标脏并立即落盘重建 rollup，
 * 让统计与看板不残留已删会话；无命中时不写盘。
 * @param threadId 被删除的会话线程 id
 * @returns 移除事件数
 */
export function purgeThreadUsage(threadId: string): number {
  const normalized = threadId.trim();
  if (!normalized || resolveStorageTarget().mode === 'disabled') {
    return 0;
  }
  const shape = readUsageSnapshot();
  const purged = purgeSessionStats({
    tokenEvents: shape.tokenEvents,
    rollupState: rollupStateOf(shape),
    threadId: normalized,
  });
  if (purged.removedEvents === 0) {
    return 0;
  }
  pendingShape = {
    tokenEvents: purged.tokenEvents,
    agentLineByDay: shape.agentLineByDay,
    rollupState: purged.rollupState,
  };
  // info 删除提交不等防抖窗口：立即落盘并由 flush 重建脏小时 rollup
  usagePersistCadence.schedule();
  usagePersistCadence.flushNow();
  notifyUsageStatsChanged();
  return purged.removedEvents;
}

/** 侧调用失败落账入参 */
export interface SideCallFailureInput {
  /** 模型 id */
  modelId: string;
  /** 侧调用用途分类 */
  purpose: IdeUsagePurpose;
  /** 捕获到的原始错误 */
  error: unknown;
  /** 发生时刻（缺省当前时间） */
  at?: number;
  /** 运行时 provider key */
  providerId?: string;
  /** 会话线程 id */
  threadId?: string;
  /** 对话模式 */
  mode?: string;
  /** 后台任务标记（与用途正交；为真时统计归类为 background） */
  background?: boolean;
}

/**
 * 记录一次侧调用失败用量（零用量 + 截断后的错误字段）。
 * 无有效错误信息时不写事件，避免空错误污染用量账本。
 * @param input 失败落账入参
 */
export function recordSideCallFailure(input: SideCallFailureInput): void {
  const errorFields = buildUsageErrorFields(input.error);
  if (!errorFields) {
    return;
  }
  recordUsageEvent({
    at: input.at ?? Date.now(),
    modelId: input.modelId,
    ...(input.providerId ? { providerId: input.providerId } : {}),
    ...(input.threadId ? { threadId: input.threadId } : {}),
    purpose: input.purpose,
    ...(input.background === true ? { background: true } : {}),
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    ...(input.mode ? { mode: input.mode } : {}),
    ...errorFields,
  });
}

/**
 * 范围用量读取结果（小时 rollup 范围事实 + side channel 归属）
 */
export interface UsageStatsRangeRead extends UsageRangeRead {
  /** 区间内 side channel 归属（会话轮次不入列） */
  sideChannels: UsageJournalSideChannelRow[];
}

/**
 * 范围用量读取（小时 rollup + 脏小时回扫；附带区间 side channel 归属）。
 * @param fromMs 范围起点（含）
 * @param toMs 范围终点（含）
 * @returns 范围事实、派生指标、精确性与 side channel 归属
 */
export function readUsageStatsRange(fromMs: number, toMs: number): UsageStatsRangeRead {
  const shape = readUsageSnapshot();
  const range = readUsageRange(
    rollupStateOf(shape),
    shape.tokenEvents.map(toRollupEvent),
    fromMs,
    toMs,
  );
  // info 复用账本 side channel 归类口径，仅对范围内事件聚合
  const records = shape.tokenEvents
    .filter((event) => typeof event.at === 'number' && event.at >= fromMs && event.at <= toMs)
    .map(toUsageJournalRecord);
  return { ...range, sideChannels: aggregateSideChannels(records) };
}

/** 读取 agent 行变更按日统计（热力图数据源；30 天外旧日期淘汰） */
export function readAgentLineByDay(): AgentLineByDay {
  const shape = readUsageSnapshot();
  return pruneAgentLineByDay(shape.agentLineByDay);
}

/** 记录一次 agent 写文件的行变更（按当日累加；disabled 短路；节奏控制延迟落盘） */
export function recordAgentLineDelta(atMs: number, add: number, del: number): void {
  if (resolveStorageTarget().mode === 'disabled') {
    return;
  }
  const shape = readUsageSnapshot();
  shape.agentLineByDay = pruneAgentLineByDay(
    applyAgentLineDelta(shape.agentLineByDay, atMs, { add, del }),
  );
  pendingShape = shape;
  usagePersistCadence.schedule();
  // info 用量数据变更：请求版本递增（节流合并后广播给渲染层）
  notifyUsageStatsChanged();
}

/** agentLineByDay 保留窗口裁剪（仅保留 30 天内的日期键） */
function pruneAgentLineByDay(byDay: AgentLineByDay): AgentLineByDay {
  // info 与写入侧 localDateKey 同口径（本地时区）；toISOString 为 UTC，UTC+8 下边界日期会错位一天
  const cutoffDay = localDateKey(retentionCutoffMs());
  const out: AgentLineByDay = {};
  for (const [day, value] of Object.entries(byDay)) {
    if (day >= cutoffDay) {
      out[day] = value;
    }
  }
  return out;
}

/** 清空用量存储（IDE 数据目录重置用；两种存储目标都清） */
export function clearIdeUsageStore(): void {
  // info 清空即丢弃语义：取消挂起定时器并丢弃未落盘累积，避免旧数据复活写回
  usagePersistCadence.dispose();
  pendingShape = null;
  // info 清空即丢弃缓存，避免旧快照在后续读取中复活
  cachedShape = null;
  cachedTargetKey = null;
  usageEventLedger.clear();
  usageStore.delete(StoreStorageKey.IdeYunaUsageStore);
  const target = resolveStorageTarget();
  if (target.mode === 'file') {
    try {
      fs.rmSync(target.file, { force: true });
    } catch {
      /* 文件清理失败静默 */
    }
    // info 账本与用量快照同目录：清空即一并删除（排队删除，避免在途追加残留；锁超时静默）
    void clearUsageJournal(usageJournalFileOf(target.file)).catch(() => undefined);
  }
}

/** 退出前强制落盘（before-quit 兜底：有未落盘脏数据时同步写入，防最近用量丢失） */
export function flushIdeUsageStore(): void {
  usagePersistCadence.flushNow();
}

/**
 * 等待持久账本写入完成（测试与退出前使用）
 */
export async function flushIdeUsageJournal(): Promise<void> {
  const target = resolveStorageTarget();
  if (target.mode === 'file') {
    await flushUsageJournal(usageJournalFileOf(target.file));
  }
}

/**
 * 读取持久账本聚合（分模型/用途/side channel/本地日）。
 * 仅文件存储模式可用；未配置 dataDir 时返回 null，沿用既有统计口径。
 *
 * @returns 聚合结果或 null
 */
export async function readIdeUsageJournalAggregate(): Promise<UsageJournalAggregate | null> {
  const target = resolveStorageTarget();
  if (target.mode !== 'file') {
    return null;
  }
  return readUsageJournalAggregate(usageJournalFileOf(target.file));
}

/** 范围账本读取结果（区分未启用、缺目录与可用聚合） */
export type IdeUsageJournalRangeRead =
  | { available: false; reason: 'disabled' | 'no-directory' }
  | { available: true; aggregate: UsageJournalAggregate };

/**
 * 读取指定区间的持久账本聚合。
 * 仅文件存储模式可用；未启用或缺数据目录时返回稳定原因，供 UI 展示可读状态。
 *
 * @param fromMs 范围起点（含）
 * @param toMs 范围终点（含）
 * @returns 范围账本读取结果
 */
export async function readIdeUsageJournalRange(
  fromMs: number,
  toMs: number,
): Promise<IdeUsageJournalRangeRead> {
  const setting = settingReader();
  if (!setting.enabled) {
    return { available: false, reason: 'disabled' };
  }
  if (!setting.dataDir.trim()) {
    return { available: false, reason: 'no-directory' };
  }
  const file = usageJournalFileOf(path.join(setting.dataDir.trim(), 'usage-stats.json'));
  return { available: true, aggregate: await readUsageJournalAggregateRange(file, fromMs, toMs) };
}
