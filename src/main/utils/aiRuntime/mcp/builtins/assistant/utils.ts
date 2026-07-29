// info Assistant MCP Server - 纯逻辑辅助函数
// info 这些函数无副作用,便于单元测试

import path from 'node:path';
import {
  ALLOWED_NAVIGATION_ROUTES,
  MAX_LOG_LINES,
  MAX_SOURCE_FILE_BYTES,
  MAX_SOURCE_FILE_LINES,
} from './constants';

// info 判断导航路径是否在白名单内
// info 精确匹配或前缀匹配(以 / 分隔)均允许
export function isAllowedNavigationPath(target: string): boolean {
  // info 路径必须以 / 开头
  if (!target.startsWith('/')) {
    return false;
  }
  // info 任一白名单前缀匹配即可
  return ALLOWED_NAVIGATION_ROUTES.some(
    (route) => target === route || target.startsWith(`${route}/`),
  );
}

// info 规范化导航路径(确保以 / 开头)
export function normalizeNavigationPath(target: string): string {
  // info 已含 / 前缀原样返回
  if (target.startsWith('/')) {
    return target;
  }
  // info 否则补全前缀
  return `/${target}`;
}

// info 序列化 query 参数为 URL 查询串
// info 仅接受字符串值,其他类型忽略
export function serializeQuery(query?: Record<string, unknown>): string {
  // info 未提供或非对象返回空串
  if (!query || typeof query !== 'object') {
    return '';
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    // info 仅字符串值被接受
    if (typeof value === 'string') {
      params.set(key, value);
    }
  }
  const qs = params.toString();
  // info 有内容则加 ? 前缀
  return qs ? `?${qs}` : '';
}

// info 判断文件是否为敏感文件(不可读取)
// info 保护 .env 系列(除 .env.example)、私钥/证书、SSH 密钥等
export function isBlockedSourceFile(basename: string): boolean {
  const name = basename.toLowerCase();
  // info .env 系列但排除 .env.example
  const isSensitiveEnv = name.startsWith('.env') && name !== '.env.example';
  // info 私钥/证书扩展
  const isPrivateKeyOrCert = /\.(pem|key|p12|pfx)$/.test(name);
  // info 精确敏感文件名
  const isExactSensitive = [
    'credentials.json',
    'id_rsa',
    'id_dsa',
    'id_ecdsa',
    'id_ed25519',
  ].includes(name);
  return isSensitiveEnv || isPrivateKeyOrCert || isExactSensitive;
}

// info 解析日志行数参数(默认值 + 上下限钳制)
export function resolveLogLines(requested?: number): number {
  // info 未提供用默认值
  if (requested === undefined || requested === null) {
    return MAX_LOG_LINES / 10; // info 默认 50 行
  }
  // info 非法值用默认值
  if (!Number.isFinite(requested) || requested <= 0) {
    return MAX_LOG_LINES / 10;
  }
  // info 上限钳制
  return Math.min(Math.max(Math.floor(requested), 1), MAX_LOG_LINES);
}

// info 从日志文本中提取最后 N 行
export function tailLines(content: string, lines: number): string {
  // info 按换行分割
  const all = content.split('\n');
  // info 取最后 N 行
  const tail = all.slice(-lines);
  return tail.join('\n');
}

// info 从日志文本中提取错误/警告行(ERROR/WARN/error/warn)
// info 倒序扫描以便优先返回最近的错误
export function extractErrorLines(content: string, limit: number): string[] {
  const errorPattern = /\b(ERROR|WARN|error|warn)\b/;
  const lines = content.split('\n');
  const result: string[] = [];
  // info 倒序扫描
  for (let i = lines.length - 1; i >= 0 && result.length < limit; i--) {
    if (errorPattern.test(lines[i])) {
      result.push(lines[i]);
    }
  }
  // info 反转为时间顺序
  return result.reverse();
}

// info 脱敏 URL,仅保留 origin(协议+主机+端口)
// info 防止在诊断输出中泄露 token/密码等敏感查询参数
export function redactUrlToOrigin(url: string | undefined | null): string | undefined {
  // info 空值原样返回
  if (url === null || url === undefined) {
    return undefined;
  }
  try {
    const parsed = new URL(url);
    return parsed.origin;
  } catch {
    // info 无法解析则返回原始字符串(已被调用方判断为可显示)
    return url;
  }
}

// info 校验 read_source 路径是否在允许的根目录内
// info 防止路径遍历攻击(如 ../../../etc/passwd)
export function isPathWithinRoot(target: string, root: string): boolean {
  // info 规范化两个路径
  const normalizedTarget = path.normalize(target);
  const normalizedRoot = path.normalize(root);
  // info 完全相等允许
  if (normalizedTarget === normalizedRoot) {
    return true;
  }
  // info 必须以 root + 分隔符 开头(避免 /app-root-evil 绕过)
  const separator = process.platform === 'win32' ? '\\' : '/';
  return normalizedTarget.startsWith(normalizedRoot + separator);
}

// info 截断文件内容(按行数)
export function truncateFileContent(content: string, maxLines: number = MAX_SOURCE_FILE_LINES): string {
  const lines = content.split('\n');
  // info 未超限原样返回
  if (lines.length <= maxLines) {
    return content;
  }
  // info 截断并附加标记
  return lines.slice(0, maxLines).join('\n') + `\n... [已截断,共 ${lines.length} 行]`;
}

// info 判断文件大小是否超过限制
export function isFileSizeExceeded(bytes: number, limit: number = MAX_SOURCE_FILE_BYTES): boolean {
  return bytes > limit;
}

// info 格式化字节数为 KB/MB 字符串
export function formatBytes(bytes: number): string {
  // info 小于 1KB
  if (bytes < 1024) {
    return `${bytes}B`;
  }
  // info 小于 1MB
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)}KB`;
  }
  // info MB 级
  return `${Math.round(bytes / 1024 / 1024)}MB`;
}

// info 将内存字节数格式化为 GB 字符串
export function formatMemoryBytes(bytes: number): string {
  // info 不到 1GB 显示为 0GB
  return `${Math.round(bytes / 1024 / 1024 / 1024)}GB`;
}
