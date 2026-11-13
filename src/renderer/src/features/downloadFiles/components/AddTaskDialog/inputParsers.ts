/** 解析后的输入 */
export interface ParsedTaskInput {
  /** 下载链接 */
  urls: string[];
  /** 自定义请求头 */
  headers: string[];
  /** User-Agent */
  userAgent?: string;
  /** Referer */
  referer?: string;
  /** Cookie */
  cookie?: string;
}

/** 链接匹配 */
const URL_PATTERN = /^(https?|ftp|magnet):/i;

/**
 * 去除首尾引号
 * @param value 原始值
 * @returns 去引号后的值
 */
const stripQuotes = (value: string) => value.replace(/^['"]|['"]$/g, '');

/**
 * 拆分命令参数
 * @param command 命令文本
 * @returns 参数列表
 */
const splitCommand = (command: string) =>
  (command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(stripQuotes);

/**
 * 解析 cURL 命令
 * @param command cURL 文本
 * @returns 解析结果
 */
const parseCurl = (command: string): ParsedTaskInput | null => {
  const tokens = splitCommand(command.replace(/\\\r?\n/g, ' '));
  if (tokens[0]?.toLowerCase() !== 'curl') {
    return null;
  }

  const result: ParsedTaskInput = { urls: [], headers: [] };
  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    const next = tokens[index + 1];
    if (['-H', '--header'].includes(token) && next) {
      result.headers.push(next);
      index += 1;
      continue;
    }
    if (['-A', '--user-agent'].includes(token) && next) {
      result.userAgent = next;
      index += 1;
      continue;
    }
    if (['-e', '--referer'].includes(token) && next) {
      result.referer = next;
      index += 1;
      continue;
    }
    if (['-b', '--cookie'].includes(token) && next) {
      result.cookie = next;
      index += 1;
      continue;
    }
    if (token === '--url' && next) {
      result.urls.push(next);
      index += 1;
      continue;
    }
    if (!token.startsWith('-') && URL_PATTERN.test(token)) {
      result.urls.push(token);
    }
  }

  return result.urls.length > 0 ? result : null;
};

/**
 * 递归收集 JSON 中的链接
 * @param value JSON 值
 * @param urls 输出列表
 */
const collectJsonUrls = (value: unknown, urls: string[]) => {
  if (typeof value === 'string') {
    if (URL_PATTERN.test(value.trim())) {
      urls.push(value.trim());
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectJsonUrls(item, urls));
    return;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach((item) => collectJsonUrls(item, urls));
  }
};

/**
 * 解析新建任务输入
 * 支持普通链接、cURL 命令与 JSON 链接数组
 * @param input 原始输入
 * @returns 解析结果
 */
export const parseTaskInput = (input: string): ParsedTaskInput => {
  const text = input.trim();
  const result: ParsedTaskInput = { urls: [], headers: [] };
  if (!text) {
    return result;
  }

  // cURL 命令可跨行
  if (text.toLowerCase().startsWith('curl ')) {
    return parseCurl(text) ?? result;
  }

  // JSON 链接数组或对象
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      collectJsonUrls(JSON.parse(text), result.urls);
      return result;
    } catch {
      // 非合法 JSON 时继续按普通链接处理
    }
  }

  // 普通多行链接
  text
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      if (line.toLowerCase().startsWith('curl ')) {
        const parsed = parseCurl(line);
        if (parsed) {
          result.urls.push(...parsed.urls);
          result.headers.push(...parsed.headers);
          result.userAgent ||= parsed.userAgent;
          result.referer ||= parsed.referer;
          result.cookie ||= parsed.cookie;
        }
        return;
      }
      if (URL_PATTERN.test(line)) {
        result.urls.push(line);
      }
    });

  return result;
};
