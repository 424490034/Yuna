/**
 * 流规则运行状态
 *
 * 每条流持有独立缓冲、下发游标与规则游标，保证并发流互不串扰。
 */
import { cloneRuleRegexes } from './ttsrRuleCompile';
import {
  TTSR_STREAM_EXCERPT_MAX_CHARS,
  type CompiledTtsrStreamRule,
  type TtsrRepeatPolicy,
} from './ttsrRuleTypes';

/** 单条规则在单条流内的运行状态 */
export interface RuleRuntime {
  /** 已消费到的缓冲偏移 */
  lastEnd: number;
  /** 已触发次数 */
  fires: number;
  /** 每流独享的正则实例 */
  regexes: RegExp[];
}

/** 单条流的运行状态 */
export interface StreamRuntime {
  /** 流标识 */
  key: string;
  /** 追加缓冲 */
  buffer: string;
  /** 已下发的缓冲偏移 */
  emitted: number;
  /** 是否超过缓冲上限 */
  overflowed: boolean;
  /** 是否已要求中断 */
  interrupted: boolean;
  /** 规则运行状态 */
  rules: Map<string, RuleRuntime>;
}

/** 创建流状态 */
export function createStreamRuntime(key: string): StreamRuntime {
  return {
    key,
    buffer: '',
    emitted: 0,
    overflowed: false,
    interrupted: false,
    rules: new Map<string, RuleRuntime>(),
  };
}

/** 创建规则运行状态 */
export function createRuleRuntime(rule: CompiledTtsrStreamRule): RuleRuntime {
  return {
    lastEnd: 0,
    fires: 0,
    regexes: cloneRuleRegexes(rule),
  };
}

/** 重复策略转次数上限 */
export function repeatLimit(policy: TtsrRepeatPolicy): number {
  if (policy === 'always') {
    return Number.POSITIVE_INFINITY;
  }
  if (policy === 'once') {
    return 1;
  }
  return Math.max(1, Math.floor(policy));
}

/** 截断命中片段 */
export function excerptOf(text: string): string {
  return text.length > TTSR_STREAM_EXCERPT_MAX_CHARS
    ? `${text.slice(0, TTSR_STREAM_EXCERPT_MAX_CHARS)}…`
    : text;
}
