// info 输出清洗器
// info 对 AI 输出进行脱敏处理，防止敏感信息泄露
// info 设计原则：精确优先于召回（precision over recall）

import type { SanitizeResult } from './types';
import { SensitiveDataType } from './types';

// info 敏感信息模式定义
interface SensitivePattern {
  type: SensitiveDataType;
  // info 正则表达式
  regex: RegExp;
  // info 替换模板
  replacement: string;
  // info 描述
  description: string;
}

// info 敏感信息模式列表
// info 使用白名单方式，只匹配明确已知的敏感信息格式
const SENSITIVE_PATTERNS: SensitivePattern[] = [
  // info PEM 私钥
  {
    type: SensitiveDataType.PEM_PRIVATE_KEY,
    regex: /-----BEGIN\s+(RSA|EC|OPENSSH|DSA)\s+PRIVATE\s+KEY-----[\s\S]*?-----END\s+\1\s+PRIVATE\s+KEY-----/g,
    replacement: '[REDACTED PRIVATE KEY]',
    description: 'PEM private key',
  },
  // info AWS Access Key（AKIA 开头 + 16 位大写字母数字）
  {
    type: SensitiveDataType.AWS_ACCESS_KEY,
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
    replacement: '[REDACTED AWS ACCESS KEY]',
    description: 'AWS access key',
  },
  // info AWS Secret Key（仅在 aws_secret_access_key 赋值后）
  {
    type: SensitiveDataType.AWS_SECRET_KEY,
    regex: /(aws_secret_access_key\s*[=:]\s*['"]?)[A-Za-z0-9/+]{40}(['"]?)/g,
    replacement: '$1[REDACTED]$2',
    description: 'AWS secret key',
  },
  // info Bearer Token（Bearer 前缀 + 20+ 字符）
  {
    type: SensitiveDataType.BEARER_TOKEN,
    regex: /\bBearer\s+[A-Za-z0-9\-_.]{20,}\b/g,
    replacement: 'Bearer [REDACTED]',
    description: 'Bearer token',
  },
  // info GitHub PAT（ghp_ 前缀）
  {
    type: SensitiveDataType.GITHUB_PAT,
    regex: /\bghp_[A-Za-z0-9]{36,}\b/g,
    replacement: '[REDACTED GITHUB PAT]',
    description: 'GitHub personal access token',
  },
  // info Anthropic API Key（sk-ant- 前缀）
  {
    type: SensitiveDataType.ANTHROPIC_KEY,
    regex: /\bsk-ant-[A-Za-z0-9]{32,}\b/g,
    replacement: '[REDACTED ANTHROPIC KEY]',
    description: 'Anthropic API key',
  },
  // info OpenAI API Key（sk- 或 sk-proj- 前缀）
  {
    type: SensitiveDataType.OPENAI_KEY,
    regex: /\bsk-proj-[A-Za-z0-9]{20,}\b|\bsk-[A-Za-z0-9]{20,}(?![A-Za-z0-9])/g,
    replacement: '[REDACTED OPENAI KEY]',
    description: 'OpenAI API key',
  },
  // info SSH 公钥内容（AAAA 开头 + 100+ 字符 base64）
  {
    type: SensitiveDataType.SSH_PUBLIC_KEY,
    regex: /\bAAAA[0-9A-Za-z+/]{100,}(?:[=]{0,2})?(?:\s+\S+)?\b/g,
    replacement: '[REDACTED SSH PUBLIC KEY]',
    description: 'SSH public key content',
  },
];

// info 键值对敏感字段白名单
const SENSITIVE_KEY_NAMES = [
  'api_key', 'api-key', 'apikey',
  'secret', 'secret_key', 'secret-key',
  'password', 'passwd',
  'token', 'access_token', 'access-token',
  'private_key', 'private-key',
  'auth_token', 'auth-token',
];

// info 键值对模式（仅在白名单 key 名 + 16+ 字符值时匹配）
const KEY_VALUE_PATTERN = new RegExp(
  `(['"]?)(?:${SENSITIVE_KEY_NAMES.join('|')})\\1\\s*[=:]\\s*['"][A-Za-z0-9_\\-]{16,}['"]`,
  'gi',
);

// info 脱敏文本中的敏感信息
export function sanitizeChannelOutput(text: string): SanitizeResult {
  let processed = text;
  let redacted = false;

  // info 遍历所有敏感模式进行脱敏
  for (const pattern of SENSITIVE_PATTERNS) {
    if (pattern.regex.test(processed)) {
      processed = processed.replace(pattern.regex, pattern.replacement);
      redacted = true;
    }
  }

  // info 键值对模式脱敏
  if (KEY_VALUE_PATTERN.test(processed)) {
    processed = processed.replace(
      KEY_VALUE_PATTERN,
      (match) => {
        // info 保留 key 名，脱敏 value
        const eqIndex = match.indexOf('=');
        if (eqIndex === -1) {
          const colonIndex = match.indexOf(':');
          if (colonIndex !== -1) {
            return match.substring(0, colonIndex + 1) + ' "[REDACTED]"';
          }
          return match;
        }
        return match.substring(0, eqIndex + 1) + ' "[REDACTED]"';
      },
    );
    redacted = true;
  }

  return { text: processed, redacted };
}

// info 检查文本是否包含敏感信息（不脱敏，仅检查）
export function containsSensitiveInfo(text: string): boolean {
  for (const pattern of SENSITIVE_PATTERNS) {
    if (pattern.regex.test(text)) {
      return true;
    }
  }
  return KEY_VALUE_PATTERN.test(text);
}