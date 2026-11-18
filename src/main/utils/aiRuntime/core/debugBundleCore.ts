/**
 * 调试包组装
 *
 * 口径：
 * - 汇总「环境信息 + 最近事件 + span 聚合 + 用量归因 + 备注」为可序列化调试包；
 * - 组装前强制脱敏：键名命中敏感词的值一律掩码，字符串中的疑似密钥形态做替换；
 * - 输出为纯 JSON 友好结构（可直接落盘或随问题反馈提交）。
 */

import { redactCredentials } from './credentialPatternsCore';
import { guardOutbound } from './outboundGuardCore';

/** 敏感键名匹配（大小写无关子串） */
const SENSITIVE_KEY_PATTERNS = [
  'apikey',
  'api_key',
  'secret',
  'token',
  'password',
  'passwd',
  'pwd',
  'authorization',
  'cookie',
  'credential',
  'privatekey',
  'private_key',
  'connectionstring',
  'connection_string',
  'databaseurl',
  'database_url',
  'dsn',
];

/** 掩码占位 */
export const REDACTED_PLACEHOLDER = '***';

/** 调试包输入 */
export interface DebugBundleInput {
  /** 应用/运行时版本信息 */
  versions?: Record<string, string>;
  /** 环境摘要（平台、架构等，不含用户名/路径敏感信息） */
  environment?: Record<string, string>;
  /** 最近事件（可含载荷预览） */
  events?: readonly unknown[];
  /** span 聚合 */
  spans?: readonly unknown[];
  /** 错误信息（Error / 字符串 / 结构化错误） */
  errors?: readonly unknown[];
  /** 用量归因 */
  usage?: unknown;
  /** 诊断报告（可选，结构化随包交付） */
  doctor?: unknown;
  /** 自由备注 */
  notes?: readonly string[];
}

/** 裁剪计数（仅超限时出现） */
export interface DebugBundleTruncation {
  /** 丢弃的事件数 */
  events: number;
  /** 丢弃的 span 数 */
  spans: number;
  /** 丢弃的错误数 */
  errors: number;
  /** 丢弃的备注数 */
  notes: number;
}

/** 调试包 */
export interface DebugBundle {
  /** 生成时间（ISO） */
  generatedAt: string;
  /** 版本信息 */
  versions: Record<string, string>;
  /** 环境摘要 */
  environment: Record<string, string>;
  /** 事件 */
  events: unknown[];
  /** span 聚合 */
  spans: unknown[];
  /** 错误信息 */
  errors: unknown[];
  /** 用量归因 */
  usage?: unknown;
  /** 诊断报告 */
  doctor?: unknown;
  /** 备注 */
  notes: string[];
  /** 裁剪计数（仅超限时出现） */
  truncation?: DebugBundleTruncation;
}

/**
 * 判定键名是否敏感
 *
 * @param key 键名
 * @returns 是否敏感
 */
export function isSensitiveKey(key: string): boolean {
  const lowered = key.toLowerCase();
  return SENSITIVE_KEY_PATTERNS.some((pattern) => lowered.includes(pattern));
}

/**
 * 深度脱敏
 *
 * @param value 任意值
 * @param depth 当前深度（防止循环引用）
 * @returns 脱敏后的值
 */
export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 6) {
    return '[depth-limit]';
  }
  if (typeof value === 'string') {
    // info 复用内置形态引擎：JWT/PEM/AWS/GitHub/Slack/数据库 DSN/云厂商 key 统一替换
    return redactCredentials(value).text;
  }
  if (value instanceof Error) {
    // info 错误对象按名称/消息/堆栈展开，避免落到空对象而漏掉明文
    return {
      name: value.name,
      message: redactCredentials(value.message).text,
      ...(value.stack ? { stack: redactCredentials(value.stack).text } : {}),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item, depth + 1));
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    result[key] = isSensitiveKey(key) ? REDACTED_PLACEHOLDER : redactSecrets(entry, depth + 1);
  }
  return result;
}

/**
 * 组装调试包
 *
 * @param input 输入
 * @param now 生成时间（可注入）
 * @returns 调试包
 */
export function buildDebugBundle(input: DebugBundleInput, now: () => number = Date.now): DebugBundle {
  return {
    generatedAt: new Date(now()).toISOString(),
    versions: (redactSecrets(input.versions ?? {}) as Record<string, string>),
    environment: (redactSecrets(input.environment ?? {}) as Record<string, string>),
    events: (redactSecrets(input.events ?? []) as unknown[]),
    spans: (redactSecrets(input.spans ?? []) as unknown[]),
    errors: (redactSecrets(input.errors ?? []) as unknown[]),
    ...(input.usage === undefined ? {} : { usage: redactSecrets(input.usage) }),
    ...(input.doctor === undefined ? {} : { doctor: redactSecrets(input.doctor) }),
    notes: (input.notes ?? []).map((note) => String(redactSecrets(note))),
  };
}

/**
 * 序列化调试包（两空格缩进，便于人工阅读）
 *
 * @param bundle 调试包
 * @returns JSON 文本
 */
export function serializeDebugBundle(bundle: DebugBundle): string {
  const serialized = JSON.stringify(bundle, null, 2);
  // info 调试包是外发出口：统一过外发闸，命中运行期凭据即脱敏
  return guardOutbound({
    text: serialized,
    channel: 'debug-bundle',
    policy: { defaultAction: 'redact' },
  }).text;
}
