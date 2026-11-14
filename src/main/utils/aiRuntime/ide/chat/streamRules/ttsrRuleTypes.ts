/**
 * 流中规则模型
 *
 * 规则在流式增量中持续匹配输出文本，命中后按动作触发纠正提示、
 * 中断续跑或文本替换；全局默认关闭，开启后可再用白名单收窄。
 */

/** 规则匹配的流来源 */
export type TtsrStreamSource = 'text' | 'thinking' | 'tool';

/** 纠偏动作：warn=注入纠正提示，interrupt=中断当前流并续跑，replace=替换命中文本 */
export type TtsrStreamAction = 'warn' | 'interrupt' | 'replace';

/** 重复触发策略：once=每个流一次，always=每次非重叠命中，数字=每流次数上限 */
export type TtsrRepeatPolicy = 'once' | 'always' | number;

/** 单条流规则定义 */
export interface TtsrStreamRule {
  /** 规则唯一名（白名单与遥测使用） */
  name: string;
  /** 正则表达式源（单条或多条） */
  pattern: string | readonly string[];
  /** 正则标志（缺省自动补 g） */
  flags?: string;
  /** 纠偏动作（缺省按 replacement 推断） */
  action?: TtsrStreamAction;
  /** 生效来源（缺省仅正文） */
  scope?: TtsrStreamSource | readonly TtsrStreamSource[];
  /** 纠正提示文本（warn / interrupt 使用） */
  correction?: string;
  /** 替换文本（replace 使用） */
  replacement?: string;
  /** 重复触发策略（缺省 once） */
  repeat?: TtsrRepeatPolicy;
  /** 规则级开关（缺省启用） */
  enabled?: boolean;
}

/** 规则引擎配置 */
export interface TtsrStreamRuleConfig {
  /** 总开关（缺省关闭） */
  enabled?: boolean;
  /** 规则清单 */
  rules?: readonly TtsrStreamRule[];
  /** 白名单（存在时仅名单内规则生效；空数组表示全部关闭） */
  allowRules?: readonly string[];
  /** 输出滞留字符数（跨块替换所需，缺省 64） */
  holdbackChars?: number;
  /** 单流缓冲上限（超限降级直通） */
  maxBufferChars?: number;
}

/** 编译后的单条规则 */
export interface CompiledTtsrStreamRule {
  /** 规则名 */
  name: string;
  /** 正则源清单 */
  patterns: readonly string[];
  /** 正则标志 */
  flags: string;
  /** 纠偏动作 */
  action: TtsrStreamAction;
  /** 生效来源集合 */
  scopes: ReadonlySet<TtsrStreamSource>;
  /** 纠正提示 */
  correction?: string;
  /** 替换文本 */
  replacement?: string;
  /** 重复策略 */
  repeat: TtsrRepeatPolicy;
  /** 模式最大跨度估计（用于扫描回退与滞留窗口） */
  maxPatternChars: number;
}

/** 规则编译问题（异常规则降级记录） */
export interface TtsrRuleCompileIssue {
  /** 规则名 */
  ruleName: string;
  /** 出问题的正则源 */
  pattern: string;
  /** 失败原因 */
  reason: string;
}

/** 单次命中 */
export interface TtsrStreamMatch {
  /** 规则名 */
  ruleName: string;
  /** 实际执行动作（replace 迟到时降级为 warn） */
  action: TtsrStreamAction;
  /** 命中片段（截断） */
  excerpt: string;
  /** 命中起点（流缓冲内偏移） */
  start: number;
  /** 命中终点 */
  end: number;
  /** 替换是否已生效 */
  applied: boolean;
  /** 降级原因 */
  reason?: string;
}

/** 校正提示（供宿主注入下一请求） */
export interface TtsrStreamNotice {
  /** 规则名 */
  ruleName: string;
  /** 纠偏动作 */
  action: TtsrStreamAction;
  /** 命中片段 */
  excerpt: string;
  /** 注入文本 */
  correction?: string;
  /** 降级原因 */
  reason?: string;
}

/** 遥测事件（误触发与降级观测） */
export type TtsrStreamTelemetryKind =
  | 'match'
  | 'repeat_suppressed'
  | 'late_match'
  | 'rule_degraded'
  | 'buffer_overflow';

/** 遥测事件载荷 */
export interface TtsrStreamTelemetryEvent {
  /** 事件类型 */
  kind: TtsrStreamTelemetryKind;
  /** 规则名 */
  ruleName?: string;
  /** 流标识 */
  streamKey?: string;
  /** 流来源 */
  source?: TtsrStreamSource;
  /** 纠偏动作 */
  action?: TtsrStreamAction;
  /** 命中片段 */
  excerpt?: string;
  /** 补充说明 */
  reason?: string;
}

/** 单次投喂决策 */
export interface TtsrStreamDecision {
  /** 可安全输出的文本（替换已应用） */
  text: string;
  /** 本次命中 */
  matches: TtsrStreamMatch[];
  /** 需要注入的校正提示 */
  notices: TtsrStreamNotice[];
  /** 是否要求中断当前流 */
  interrupt: boolean;
  /** 中断时可直接续跑的纠正指令 */
  interruptCorrection?: string;
}

/** 引擎统计 */
export interface TtsrStreamStats {
  /** 当前活跃流数 */
  streams: number;
  /** 累计命中数 */
  matches: number;
  /** 重复抑制次数 */
  suppressed: number;
  /** 降级次数（异常规则与缓冲超限） */
  degraded: number;
  /** 替换生效次数 */
  replacements: number;
  /** 迟到命中次数 */
  lateMatches: number;
}

/** 缺省输出滞留字符数 */
export const TTSR_STREAM_DEFAULT_HOLDBACK_CHARS = 64;

/** 缺省单流缓冲上限 */
export const TTSR_STREAM_DEFAULT_MAX_BUFFER_CHARS = 262_144;

/** 单流缓冲下限 */
export const TTSR_STREAM_MIN_BUFFER_CHARS = 1_024;

/** 输出滞留上限 */
export const TTSR_STREAM_MAX_HOLDBACK_CHARS = 4_096;

/** 命中片段展示上限 */
export const TTSR_STREAM_EXCERPT_MAX_CHARS = 120;

/** 每轮中断纠偏上限 */
export const TTSR_STREAM_MAX_CORRECTIONS = 2;
