/**
 * 流中规则模型
 *
 * 规则在流式增量中持续匹配输出文本，命中后按动作触发纠正提示、
 * 中断续跑或文本替换；全局默认关闭，开启后可再用白名单收窄。
 */

/** 规则匹配的流来源（正文 / 思考 / 工具参数） */
export type TtsrStreamSource = 'text' | 'thinking' | 'tool';

/** 工具细粒度作用域（工具名 + 文件路径 glob；两者皆缺省表示任意工具流） */
export interface TtsrStreamToolScope {
  /** 工具名（小写；缺省不限工具） */
  tool?: string;
  /** 文件路径 glob（缺省不限路径） */
  glob?: string;
}

/** 纠偏动作：warn=注入纠正提示，interrupt=中断当前流并续跑，replace=替换命中文本 */
export type TtsrStreamAction = 'warn' | 'interrupt' | 'replace';

/** 重复触发策略：once=每个流一次，always=每次非重叠命中，数字=每流次数上限 */
export type TtsrRepeatPolicy = 'once' | 'always' | number;

/** 单条流规则定义 */
export interface TtsrStreamRule {
  /** 规则唯一名（白名单与遥测使用） */
  name: string;
  /** 正则表达式源（单条或多条；与 astCondition/question 至少一项） */
  pattern?: string | readonly string[];
  /** 正则标志（缺省自动补 g） */
  flags?: string;
  /** ast-grep 结构模式（工具快照使用，支持 $NAME/$$$NAME 元变量） */
  astCondition?: string | readonly string[];
  /** 判官问题（完成后判定，命中只做不中断提示） */
  question?: string;
  /** 纠偏动作（缺省按 replacement 推断） */
  action?: TtsrStreamAction;
  /** 生效来源（缺省仅正文） */
  scope?: TtsrStreamSource | readonly TtsrStreamSource[];
  /** 工具细粒度作用域（工具名 + 文件路径 glob；非空时自动纳入 tool 源） */
  toolScopes?: readonly TtsrStreamToolScope[];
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
  /** 是否合并内置默认规则（仅显式 false 关闭；随 streamRules.enabled 生效） */
  builtinRules?: boolean;
  /** 整体禁用的规则名（内置与用户规则一视同仁） */
  disabledRules?: readonly string[];
  /** 输出滞留字符数（跨块替换所需，缺省 64） */
  holdbackChars?: number;
  /** 单流缓冲上限（超限降级直通） */
  maxBufferChars?: number;
}

/** 编译后的工具细粒度作用域 */
export interface CompiledTtsrStreamToolScope {
  /** 工具名（小写；缺省不限） */
  tool?: string;
  /** 文件路径 glob 原文 */
  glob?: string;
  /** 文件路径 glob 编译产物（非法模式缺省） */
  pathGlob?: RegExp;
}

/** 编译后的单条规则 */
export interface CompiledTtsrStreamRule {
  /** 规则名 */
  name: string;
  /** 正则源清单 */
  patterns: readonly string[];
  /** 正则标志 */
  flags: string;
  /** ast-grep 结构模式清单 */
  astPatterns: readonly string[];
  /** 判官问题（存在时不参与流中正则匹配） */
  question?: string;
  /** 纠偏动作 */
  action: TtsrStreamAction;
  /** 生效来源集合 */
  scopes: ReadonlySet<TtsrStreamSource>;
  /** 工具细粒度作用域（已编译路径 glob） */
  toolScopes: readonly CompiledTtsrStreamToolScope[];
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
  /** 命中起点（流缓冲内偏移；结构/判官命中为 -1） */
  start: number;
  /** 命中终点（流缓冲内偏移；结构/判官命中为 -1） */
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

/** ast-grep 匹配输入 */
export interface TtsrAstMatchInput {
  /** 工具快照文本 */
  snapshot: string;
  /** 结构模式清单 */
  patterns: readonly string[];
  /** 关联文件路径（用于推断语言） */
  filePath?: string;
  /** 工具名（观测用） */
  toolName?: string;
}

/** ast-grep 匹配器（异步，便于走原生/worker 实现） */
export type TtsrAstMatcher = (input: TtsrAstMatchInput) => Promise<boolean>;

/** 判官输入 */
export interface TtsrJudgeInput {
  /** 规则自带问题 */
  question: string;
  /** 已完成输出正文 */
  content: string;
  /** 输出主题（回复 / 工具调用等） */
  subject: string;
}

/** 判官返回值：yes 概率（0~1） */
export type TtsrJudge = (input: TtsrJudgeInput) => Promise<number>;

/** 结构快照投喂输入 */
export interface TtsrAstSnapshotInput {
  /** 流隔离标识 */
  streamKey: string;
  /** 工具快照文本 */
  snapshot: string;
  /** 工具名 */
  toolName?: string;
  /** 关联文件路径 */
  filePath?: string;
  /** 中断纠偏当前尝试次数（缺省 1） */
  correctionAttempt?: number;
  /** 中断纠偏次数上限（缺省内置上限） */
  correctionMaxAttempts?: number;
}

/** 判官输出投喂输入 */
export interface TtsrJudgeOutputInput {
  /** 已完成输出正文 */
  content: string;
  /** 输出主题 */
  subject: string;
  /** 流来源（缺省正文） */
  source?: TtsrStreamSource;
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
  /** 结构命中次数 */
  astMatches: number;
  /** 判官命中次数 */
  judgedMatches: number;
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

/** ast-grep 最小快照长度（过短视为无效） */
export const TTSR_AST_MIN_SNAPSHOT_CHARS = 1;

/** 判官输入正文上限（字符） */
export const TTSR_JUDGE_MAX_CONTENT_CHARS = 12_000;

/** 判官命中阈值（yes 概率） */
export const TTSR_JUDGE_THRESHOLD = 0.7;
