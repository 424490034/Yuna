/**
 * 编排策略切换类型定义
 * 参照CrewAI的Process枚举和AutoGen的SelectorGroupChat设计
 * 包含策略配置、切换模式、影响分析、变更历史等类型
 */
import type { OrchestrationStrategy } from './orchestration';

/* 策略切换模式 */
export type StrategySwitchMode = 'immediate' | 'after_current_task' | 'next_task';

/* 策略参数定义 */
export interface StrategyParam {
  /* 参数Key */
  key: string;
  /* 参数显示名称 */
  displayName: string;
  /* 参数类型 */
  type: 'number' | 'boolean' | 'string' | 'select';
  /* 默认值 */
  defaultValue: string | number | boolean;
  /* 可选值（select类型） */
  options?: string[];
  /* 最小值（number类型） */
  minValue?: number;
  /* 最大值（number类型） */
  maxValue?: number;
  /* 参数描述 */
  description: string;
}

/* 编排策略配置 */
export interface StrategyConfig {
  /* 策略唯一ID */
  id: string;
  /* 策略名称 */
  name: string;
  /* 策略显示名称 */
  displayName: string;
  /* 策略描述 */
  description: string;
  /* 策略图标 */
  icon: string;
  /* 策略类型 */
  type: OrchestrationStrategy;
  /* 默认最大并发数 */
  defaultMaxConcurrency: number;
  /* 是否支持手动触发 */
  supportsManualTrigger: boolean;
  /* 是否支持动态切换 */
  supportsDynamicSwitch: boolean;
  /* 策略参数 */
  params: StrategyParam[];
  /* 适用场景描述 */
  applicableScenarios: string[];
}

/* 策略列表查询参数 */
export interface StrategyListRequest {
  /* 房间ID */
  roomId: string;
}

/* 策略列表查询结果 */
export interface StrategyListResult {
  /* 可用策略列表 */
  strategies: StrategyConfig[];
  /* 当前策略ID */
  currentStrategyId: string;
}

/* 当前策略查询参数 */
export interface StrategyCurrentRequest {
  /* 房间ID */
  roomId: string;
}

/* 当前策略查询结果 */
export interface StrategyCurrentResult {
  /* 当前策略配置 */
  strategy: StrategyConfig;
  /* 运行时参数值 */
  runtimeParams: Record<string, string | number | boolean>;
  /* 当前并发数 */
  currentConcurrency: number;
  /* 策略生效时间 */
  effectiveSince: number;
  /* 是否可切换 */
  canSwitch: boolean;
  /* 不可切换原因 */
  cannotSwitchReason: string | null;
}

/* 策略切换请求参数 */
export interface StrategySwitchRequest {
  /* 房间ID */
  roomId: string;
  /* 目标策略ID */
  targetStrategyId: string;
  /* 运行时参数 */
  runtimeParams?: Record<string, string | number | boolean>;
  /* 切换模式 */
  switchMode: StrategySwitchMode;
  /* 是否确认切换 */
  confirmed: boolean;
}

/* 策略切换结果 */
export interface StrategySwitchResult {
  /* 是否成功 */
  success: boolean;
  /* 切换后的策略配置 */
  newStrategy: StrategyConfig | null;
  /* 新的运行时参数 */
  newRuntimeParams: Record<string, string | number | boolean>;
  /* 切换生效时间 */
  effectiveAt: number | null;
  /* 受影响的进行中子任务详情列表 */
  affectedRunningSubTasks: AffectedSubTask[];
}

/* 受影响子任务详情 */
export interface AffectedSubTask {
  /* 子任务ID */
  subTaskId: string;
  /* 子任务标题 */
  title: string;
  /* 当前状态 */
  currentStatus: string;
  /* 切换后处理方式 */
  handlingStrategy: string;
}

/* 策略切换影响分析 */
export interface StrategyImpactAnalysis {
  /* 受影响的进行中子任务数量 */
  affectedRunningCount: number;
  /* 受影响的进行中子任务详情 */
  affectedRunningSubTasks: AffectedSubTask[];
  /* 等待队列中的子任务数量 */
  pendingCount: number;
  /* 等待队列中的子任务将如何重新调度 */
  pendingReschedule: 'requeue' | 'keep_order' | 'reorder';
  /* 预估完成时间变化(ms) */
  estimatedTimeDelta: number;
}

/* 预估执行计划 */
export interface EstimatedExecutionPlan {
  /* 并行分组 */
  parallelGroups: string[][];
  /* 预估总耗时(ms) */
  estimatedTotalTime: number;
  /* 最大并发数 */
  maxConcurrency: number;
}

/* 策略预览请求参数 */
export interface StrategyPreviewRequest {
  /* 房间ID */
  roomId: string;
  /* 目标策略ID */
  targetStrategyId: string;
  /* 运行时参数 */
  runtimeParams?: Record<string, string | number | boolean>;
}

/* 策略预览结果 */
export interface StrategyPreviewResult {
  /* 是否可切换 */
  canSwitch: boolean;
  /* 不可切换原因 */
  cannotSwitchReason: string | null;
  /* 影响分析 */
  impactAnalysis: StrategyImpactAnalysis;
  /* 新策略下的预估执行计划 */
  estimatedExecutionPlan: EstimatedExecutionPlan;
  /* 风险提示列表 */
  warnings: string[];
}

/* 策略变更记录 */
export interface StrategyChangeRecord {
  /* 记录ID */
  id: string;
  /* 房间ID */
  roomId: string;
  /* 原策略ID */
  fromStrategyId: string;
  /* 原策略名称 */
  fromStrategyName: string;
  /* 新策略ID */
  toStrategyId: string;
  /* 新策略名称 */
  toStrategyName: string;
  /* 切换模式 */
  switchMode: StrategySwitchMode;
  /* 变更时间戳(ms) */
  changedAt: number;
  /* 操作者 */
  changedBy: string | null;
  /* 变更原因 */
  reason: string;
}

/* 策略历史查询参数 */
export interface StrategyHistoryRequest {
  /* 房间ID */
  roomId: string;
  /* 页码 */
  page?: string | number;
  /* 每页数量 */
  pageSize?: string | number;
}

/* 策略历史查询结果 */
export interface StrategyHistoryResult {
  /* 变更记录列表 */
  records: StrategyChangeRecord[];
  /* 总数 */
  total: number;
  /* 是否还有更多 */
  hasMore: boolean;
}

/* 策略API响应泛型 */
export interface StrategyApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息（统一对象格式） */
  error: { code: string; message: string } | null;
}
