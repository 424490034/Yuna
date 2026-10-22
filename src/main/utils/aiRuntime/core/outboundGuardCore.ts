/**
 * 外发准入（敏感内容不出站）
 *
 * 口径：
 * - 所有离开本机的文本（模型请求、遥测、导出、分享）统一过本闸；
 * - 命中凭据形态后按通道策略处置：允许脱敏的通道 → 脱敏放行；其余 → **阻断**；
 * - 阻断与脱敏都产出可观测结论（形态名 + 次数），不落原始值。
 */
import { findCredentials, redactCredentials } from './credentialPatternsCore';

/** 外发处置 */
export type OutboundDecision = 'allow' | 'redact' | 'block';

/** 外发策略 */
export interface OutboundGuardPolicy {
  /** 命中后的默认处置（缺省 block） */
  defaultAction?: 'redact' | 'block';
  /** 允许脱敏放行的通道（其余按默认处置） */
  redactChannels?: readonly string[];
  /** 占位符 */
  placeholder?: string;
}

/** 外发结论 */
export interface OutboundGuardResult {
  /** 处置 */
  decision: OutboundDecision;
  /** 实际外发文本（block 时为空串） */
  text: string;
  /** 命中的形态名 */
  hitNames: string[];
  /** 命中次数 */
  hitCount: number;
  /** 说明 */
  message: string;
}

/** 默认允许脱敏的通道 */
const DEFAULT_REDACT_CHANNELS = ['export', 'share', 'debug-bundle', 'telemetry'] as const;

/**
 * 校验并处置外发文本
 *
 * @param input 外发输入（文本 / 通道 / 策略）
 * @returns 外发结论
 */
export function guardOutbound(input: {
  text: string;
  channel: string;
  policy?: OutboundGuardPolicy;
}): OutboundGuardResult {
  const placeholder = input.policy?.placeholder ?? '***';
  const hits = findCredentials(input.text);
  if (hits.length === 0) {
    return { decision: 'allow', text: input.text, hitNames: [], hitCount: 0, message: '未发现敏感内容' };
  }
  const hitNames = [...new Set(hits.map((hit) => hit.name))];
  const redactChannels = input.policy?.redactChannels ?? DEFAULT_REDACT_CHANNELS;
  const canRedact = redactChannels.includes(input.channel);
  const defaultAction = input.policy?.defaultAction ?? 'block';

  if (canRedact || defaultAction === 'redact') {
    const redacted = redactCredentials(input.text, placeholder);
    return {
      decision: 'redact',
      text: redacted.text,
      hitNames,
      hitCount: hits.length,
      message: `已脱敏 ${hits.length} 处（${hitNames.join(', ')}）`,
    };
  }

  return {
    decision: 'block',
    text: '',
    hitNames,
    hitCount: hits.length,
    message: `已阻断外发：发现 ${hits.length} 处敏感内容（${hitNames.join(', ')}）`,
  };
}
