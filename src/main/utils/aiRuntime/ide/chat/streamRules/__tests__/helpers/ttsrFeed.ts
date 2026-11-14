/**
 * 流规则测试辅助
 *
 * 统一投喂步骤与协调器构造，避免各测试文件重复。
 */
import {
  createTtsrStreamCoordinator,
  type TtsrStreamCoordinator,
  type TtsrStreamMatch,
  type TtsrStreamNotice,
  type TtsrStreamSource,
  type TtsrStreamTelemetryEvent,
} from '../../ttsrStreamCoordinator';
import type { TtsrStreamRuleConfig } from '../../ttsrRuleTypes';

/** 单次投喂步骤 */
export interface FeedStep {
  /** 流标识（缺省 s） */
  key?: string;
  /** 触发来源（缺省 text） */
  source?: TtsrStreamSource;
  /** 追加文本 */
  delta: string;
  /** 是否结束当前流 */
  final?: boolean;
}

/** 投喂结果汇总 */
export interface FeedResult {
  /** 拼接后的输出文本 */
  text: string;
  /** 全部命中 */
  matches: TtsrStreamMatch[];
  /** 全部纠正提示 */
  notices: TtsrStreamNotice[];
}

/** 依次投喂步骤并汇总输出 */
export function feed(coordinator: TtsrStreamCoordinator, steps: readonly FeedStep[]): FeedResult {
  const texts: string[] = [];
  const matches: TtsrStreamMatch[] = [];
  const notices: TtsrStreamNotice[] = [];
  for (const step of steps) {
    const decision = coordinator.push({
      streamKey: step.key ?? 's',
      source: step.source ?? 'text',
      delta: step.delta,
      ...(step.final ? { final: true } : {}),
    });
    texts.push(decision.text);
    matches.push(...decision.matches);
    notices.push(...decision.notices);
  }
  return { text: texts.join(''), matches, notices };
}

/** 构造协调器（默认开启并携带单条规则） */
export function makeCoordinator(
  overrides: Partial<TtsrStreamRuleConfig> = {},
  onTelemetry?: (event: TtsrStreamTelemetryEvent) => void,
): TtsrStreamCoordinator {
  return createTtsrStreamCoordinator({
    config: {
      enabled: true,
      rules: [{ name: 'no-danger', pattern: 'DANGER', correction: '不要输出 DANGER' }],
      ...overrides,
    },
    ...(onTelemetry ? { onTelemetry } : {}),
  });
}
