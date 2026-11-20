/** 基线场景公共类型：执行状态、依赖面、结果形状。 */
import type { LatencyAggregate, ThreadCacheMetrics, ToolCallCounts, UsageDelta } from './metrics';
import type { BaselineSnapshot } from './metrics';
import type { AuxProbeMode } from './auxProbe';

/** 场景执行状态。 */
export type ScenarioStatus = 'pass' | 'warn' | 'fail';

/** 基线依赖的应用调用面。 */
export interface ScenarioDeps {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  sendAndWait: (prompt: string, mode?: string, timeoutMs?: number) => Promise<string>;
  readMessages: () => Promise<unknown[]>;
  capture: () => Promise<BaselineSnapshot>;
  fixtureDir: string;
  /** 工作区根目录（记忆夹具定位用） */
  workspaceRoot: string;
  /** 主会话线程 id（场景统一在主线程采集，保证指标核对同口径） */
  threadId: string;
  /** 写入嵌套设置字段 */
  setSettings: (dotPath: string, value: unknown) => Promise<void>;
  /** 辅助服务探针（未启用时缺省） */
  auxProbe?: {
    setMode: (mode: AuxProbeMode) => void;
    hits: () => number;
    resetHits: () => void;
    /** 借用的现有模型条目 id（find 判官模型） */
    entryId: string;
  };
}

/** 场景执行结果。 */
export interface ScenarioOutcome {
  status: ScenarioStatus;
  reply: string;
  note?: string;
}

/** 场景定义。 */
export interface ScenarioDefinition {
  id: string;
  title: string;
  run: (deps: ScenarioDeps) => Promise<ScenarioOutcome>;
}

/** 单条消息的形状摘要（只记录长度与元数据键，不落消息正文）。 */
export interface ScenarioMessageShape {
  role: string;
  chars: number;
  metaKeys: string[];
}

/** 场景落盘结果。 */
export interface ScenarioResult {
  id: string;
  title: string;
  status: ScenarioStatus;
  durationMs: number;
  replyPreview: string;
  note?: string;
  usage: UsageDelta;
  latency: LatencyAggregate;
  toolCalls: ToolCallCounts;
  thread: ThreadCacheMetrics;
  /** 本次场景新增消息的形状摘要（判断上下文注入是否增长） */
  messages?: ScenarioMessageShape[];
}
