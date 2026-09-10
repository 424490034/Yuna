/**
 * usageStatsService — IDE 用量统计 Service 层
 * 统一持有 ide-async-usage electron-store 实例（tokenEvents + agentLineByDay 同键承载，
 * 单实例 read-modify-write 防双实例互踩），供轮次统计与写文件统计两路调用。
 */

import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import {
  applyAgentLineDelta,
  type AgentLineByDay,
} from './usageStatsCore';

/** Token 用量事件（形状对齐渲染端 UsageStatsTokenEvent） */
export interface IdeUsageEvent {
  at: number;
  modelId: string;
  input?: number;
  output?: number;
  cacheRead?: number;
  /** 缓存写入 token 数（Anthropic cache_creation_input_tokens 经 AI SDK inputTokenDetails 映射） */
  cacheWrite?: number;
  /** 对话模式（agent/plan/team 等，渲染端 Mode 列展示用） */
  mode?: string;
}

/** 用量事件保留上限（超出淘汰最旧） */
export const MAX_USAGE_EVENTS = 500;

/** 用量统计 electron-store（与 ideChatService 拆分实例，避免交叉写覆盖） */
const usageStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-usage',
});

/** 用量快照形状（tokenEvents + agentLineByDay） */
interface UsageStoreShape {
  tokenEvents: IdeUsageEvent[];
  agentLineByDay: AgentLineByDay;
}

/** 读取全量快照（缺省兜底） */
function readUsageSnapshot(): UsageStoreShape {
  const raw = usageStore.get(StoreStorageKey.IdeYunaUsageStore) as
    | Partial<UsageStoreShape>
    | undefined;
  return {
    tokenEvents: Array.isArray(raw?.tokenEvents) ? (raw.tokenEvents as IdeUsageEvent[]) : [],
    agentLineByDay: raw?.agentLineByDay && typeof raw.agentLineByDay === 'object'
      ? (raw.agentLineByDay as AgentLineByDay)
      : {},
  };
}

/** 写入全量快照 */
function writeUsageSnapshot(shape: UsageStoreShape): void {
  usageStore.set(
    StoreStorageKey.IdeYunaUsageStore,
    shape as unknown as Record<string, unknown>,
  );
}

/** 读取全部 Token 用量事件（按时间升序；形状对齐渲染端 UsageStatsTokenEvent） */
export function readIdeUsageEvents(): IdeUsageEvent[] {
  return readUsageSnapshot().tokenEvents.filter(
    (e): e is IdeUsageEvent => Boolean(e) && typeof e.at === 'number',
  );
}

/** 追加一条 Token 用量事件（超额淘汰最旧） */
export function recordUsageEvent(event: IdeUsageEvent): void {
  const shape = readUsageSnapshot();
  shape.tokenEvents = [...shape.tokenEvents, event].slice(-MAX_USAGE_EVENTS);
  writeUsageSnapshot(shape);
}

/** 读取 agent 行变更按日统计（热力图数据源） */
export function readAgentLineByDay(): AgentLineByDay {
  return readUsageSnapshot().agentLineByDay;
}

/** 记录一次 agent 写文件的行变更（按当日累加） */
export function recordAgentLineDelta(atMs: number, add: number, del: number): void {
  const shape = readUsageSnapshot();
  shape.agentLineByDay = applyAgentLineDelta(shape.agentLineByDay, atMs, { add, del });
  writeUsageSnapshot(shape);
}

/** 清空用量存储（IDE 数据目录重置用） */
export function clearIdeUsageStore(): void {
  usageStore.delete(StoreStorageKey.IdeYunaUsageStore);
}
