/**
 * 导出脱敏
 *
 * 口径：
 * - 会话导出 / 分享前统一脱敏：凭据、邮箱、用户目录、绝对路径、私网地址；
 * - 脱敏保留结构（路径换成占位、邮箱换成占位），不破坏可读性；
 * - 返回命中统计，便于导出记录与审计。
 */
import { redactCredentials } from './credentialPatternsCore';

/** 脱敏选项 */
export interface AnonymizeOptions {
  /** 占位符：凭据 */
  credentialPlaceholder?: string;
  /** 占位符：邮箱 */
  emailPlaceholder?: string;
  /** 占位符：用户目录 */
  homePlaceholder?: string;
  /** 占位符：绝对路径前缀 */
  pathPlaceholder?: string;
  /** 占位符：私网地址 */
  ipPlaceholder?: string;
}

/** 脱敏结论 */
export interface AnonymizeResult {
  /** 脱敏后文本 */
  text: string;
  /** 各类型命中次数 */
  counts: {
    credentials: number;
    emails: number;
    homePaths: number;
    absolutePaths: number;
    privateIps: number;
  };
}

/** 邮箱形态 */
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

/** 用户目录（Windows / macOS / Linux） */
const HOME_PATTERNS: readonly RegExp[] = [
  /\b[A-Za-z]:\\Users\\[^\\\s]+/g,
  /\/(?:Users|home)\/[^/\s]+/g,
];

/** Windows 绝对路径（盘符） */
const WINDOWS_ABSOLUTE = /\b[A-Za-z]:\\[^\s"'<>|]+/g;

/** POSIX 绝对路径（排除已处理的用户目录） */
const POSIX_ABSOLUTE = /(^|[\s"'(=])\/(?:opt|srv|var|etc|tmp|data|workspace)\/[^\s"'<>|)]+/g;

/** 私网 IPv4 */
const PRIVATE_IP =
  /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b/g;

/** 统计并替换 */
function replaceAll(text: string, pattern: RegExp, replacement: string): { text: string; count: number } {
  let count = 0;
  const replaced = text.replace(pattern, () => {
    count += 1;
    return replacement;
  });
  return { text: replaced, count };
}

/**
 * 脱敏导出文本
 *
 * @param text 原始文本
 * @param options 选项
 * @returns 脱敏结论
 */
export function anonymizeExport(text: string, options: AnonymizeOptions = {}): AnonymizeResult {
  const credentialPlaceholder = options.credentialPlaceholder ?? '[REDACTED_CREDENTIAL]';
  const emailPlaceholder = options.emailPlaceholder ?? '[REDACTED_EMAIL]';
  const homePlaceholder = options.homePlaceholder ?? '~';
  const pathPlaceholder = options.pathPlaceholder ?? '[REDACTED_PATH]';
  const ipPlaceholder = options.ipPlaceholder ?? '[REDACTED_IP]';

  let output = text;
  const credentials = redactCredentials(output, credentialPlaceholder);
  output = credentials.text;

  const emails = replaceAll(output, EMAIL_PATTERN, emailPlaceholder);
  output = emails.text;

  let homePaths = 0;
  for (const pattern of HOME_PATTERNS) {
    const replaced = replaceAll(output, pattern, homePlaceholder);
    output = replaced.text;
    homePaths += replaced.count;
  }

  const absolutePaths = replaceAll(output, WINDOWS_ABSOLUTE, pathPlaceholder);
  output = absolutePaths.text;
  // info POSIX 绝对路径保留行首分隔符（避免粘连前文），仅替换路径主体
  let posixCount = 0;
  output = output.replace(POSIX_ABSOLUTE, (_match: string, prefix: string) => {
    posixCount += 1;
    return `${prefix}${pathPlaceholder}`;
  });

  const privateIps = replaceAll(output, PRIVATE_IP, ipPlaceholder);
  output = privateIps.text;

  return {
    text: output,
    counts: {
      credentials: credentials.hits,
      emails: emails.count,
      homePaths,
      absolutePaths: absolutePaths.count + posixCount,
      privateIps: privateIps.count,
    },
  };
}
