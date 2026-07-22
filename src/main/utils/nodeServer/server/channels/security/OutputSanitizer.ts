import { aiLogger } from '../../../../logger';

const REDACTED = '[REDACTED]';

const SECRET_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'pem-private-key', re: /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----[\s\S]*?-----END\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----/g },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'aws-secret-key', re: /(?<=aws_secret_access_key\s*[=:]\s*)[A-Za-z0-9/+=]{40}/gi },
  { name: 'bearer-token', re: /Bearer\s+[A-Za-z0-9_\-.~+/]+=*(?:\s|$)/g },
  { name: 'key-value-secret', re: /(?:api[_-]?key|api[_-]?secret|secret[_-]?key|password|passwd|token|access[_-]?token|client[_-]?secret)\s*[=:]\s*['"]?([^\s'"]{16,})['"]?/gi },
  { name: 'github-pat', re: /\bghp_[A-Za-z0-9]{36,}\b/g },
  { name: 'anthropic-key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'openai-key', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g },
  { name: 'ssh-key-content', re: /\bAAAA(?=[A-Za-z0-9+/]*[a-z])(?=[A-Za-z0-9+/]*[A-Z])(?=[A-Za-z0-9+/]*[0-9])[A-Za-z0-9+/]{100,}={0,2}\b/g },
];

// info 对输出文本进行安全脱敏，替换敏感内容为 [REDACTED]
export function sanitizeChannelOutput(text: string): { text: string; redacted: boolean } {
  let result = text;
  let redacted = false;

  for (const { name, re } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(result)) {
      re.lastIndex = 0;
      result = result.replace(re, REDACTED);
      redacted = true;
      aiLogger.warn(`[OutputSanitizer] 已脱敏敏感内容: ${name}`);
    }
  }

  return { text: result, redacted };
}