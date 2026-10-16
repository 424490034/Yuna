// info stderr 错误提取：从子进程 stderr 中提取有意义错误并归一
// info 用于启动/运行期失败时给出可读分类（未安装/认证/权限/未知），无有效信息返回 null

import { classifyAcpError, type AcpErrorInfo } from './acp-error';

// info 常见未安装特征
const NOT_INSTALLED_PATTERNS = [
  'command not found',
  'no such file or directory',
  'enoent',
  'is not recognized as an internal or external command',
];

// info 常见认证特征
const AUTH_PATTERNS = ['authentication required', 'unauthorized', 'invalid api key', 'not logged in'];

// info 常见权限特征
const PERMISSION_PATTERNS = ['eacces', 'permission denied'];

// info 取 stderr 最后一条非空行作为摘要
function lastNonEmptyLine(stderr: string): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.length > 0 ? lines[lines.length - 1] : '';
}

// info 从 stderr 提取错误；无有效信息返回 null
export function extractStderrError(stderr: string): AcpErrorInfo | null {
  const summary = lastNonEmptyLine(stderr);
  if (!summary) {
    return null;
  }
  const lower = summary.toLowerCase();
  if (NOT_INSTALLED_PATTERNS.some((p) => lower.includes(p))) {
    return { kind: 'not_installed', retryable: false, message: summary };
  }
  if (AUTH_PATTERNS.some((p) => lower.includes(p))) {
    return { kind: 'auth_required', retryable: false, message: summary };
  }
  if (PERMISSION_PATTERNS.some((p) => lower.includes(p))) {
    return { kind: 'agent_internal', retryable: false, message: summary };
  }
  const classified = classifyAcpError({ message: summary });
  // info 无法识别时不伪造错误，交上层按原 stderr 处理
  return classified.kind === 'unknown' ? null : classified;
}
