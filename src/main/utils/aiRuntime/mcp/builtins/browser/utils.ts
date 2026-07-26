// info 浏览器 MCP 工具 - 纯逻辑辅助函数
// info 这些函数无副作用,便于单元测试
// info 与 Electron 相关的逻辑全部通过依赖注入隔离

import TurndownService from 'turndown';
import {
  DEFAULT_MAX_CONTENT_CHARS,
  type FetchFormat,
} from './constants';

// info 单例 turndown 服务(惰性初始化,避免重复构造开销)
let turndownService: TurndownService | null = null;

// info 获取 turndown 服务单例
function getTurndownService(): TurndownService {
  if (!turndownService) {
    turndownService = new TurndownService();
  }
  return turndownService;
}

// info 规范化 URL(自动补全协议/搜索)
// info - 已含 http(s) 前缀:原样返回
// info - 看起来像域名(含点):补 https://
// info - 否则视为搜索词,使用 Google 搜索
export function normalizeUrlInput(input: string): string {
  // info 去除两端空白
  const trimmed = input.trim();
  // info 已含 http(s):// 直接返回
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  // info 形如 example.com 或 sub.example.com 视为域名
  if (/^[a-zA-Z0-9][a-zA-Z0-9-]*\.[a-zA-Z]{2,}/.test(trimmed) || trimmed.includes('.')) {
    return 'https://' + trimmed;
  }
  // info 其他视为搜索词
  return 'https://www.google.com/search?q=' + encodeURIComponent(trimmed);
}

// info 截断超长内容并附加截断标记
// info 仅对字符串生效,对象原样返回
export function truncateContent(
  content: string | object,
  maxChars: number = DEFAULT_MAX_CONTENT_CHARS,
): string | object {
  // info 非字符串或未超限,原样返回
  if (typeof content !== 'string') {
    return content;
  }
  // info 未超限,原样返回
  if (content.length <= maxChars) {
    return content;
  }
  // info 截断并附加标记
  return content.slice(0, maxChars) + `\n... [已截断,原始长度 ${content.length} 字符]`;
}

// info 将原始 HTML/文本转换为指定格式
// info - html: 原样返回
// info - txt: 取 body innerText
// info - markdown: turndown 转换为 markdown
// info - json: 尝试 JSON.parse,失败则包装为 { data: raw }
export function convertContent(
  rawContent: string,
  format: FetchFormat,
  rootSelector?: string,
): string | object {
  // info 根据 selector 构造 root 表达式(默认 document.body 或 documentElement)
  const root = rootSelector
    ? `(document.querySelector(${JSON.stringify(rootSelector)}) || document.body)`
    : format === 'json' || format === 'txt'
      ? 'document.body'
      : 'document.documentElement';

  // info 暂存 root 到变量避免重复求值
  void root;

  if (format === 'html') {
    return rawContent;
  }

  if (format === 'markdown') {
    return getTurndownService().turndown(rawContent);
  }

  if (format === 'txt') {
    return rawContent;
  }

  // info json:尝试解析
  try {
    return JSON.parse(rawContent);
  } catch {
    // info 解析失败,包装为 { data: raw }
    return { data: rawContent };
  }
}

// info 构造 CDP Runtime.evaluate 表达式
// info 根据格式和 selector 决定取哪个属性(innerText / outerHTML)
export function buildFetchExpression(format: FetchFormat, selector?: string): string {
  // info 确定 root 元素
  const root = selector
    ? `(document.querySelector(${JSON.stringify(selector)}) || document.body)`
    : format === 'json' || format === 'txt'
      ? 'document.body'
      : 'document.documentElement';

  // info json/txt 取 innerText,html/markdown 取 outerHTML
  if (format === 'json' || format === 'txt') {
    return `${root}.innerText`;
  }
  return `${root}.outerHTML`;
}

// info 校验并解析 timeout 参数(默认值 + 上下限)
export function resolveTimeout(
  value: number | undefined,
  defaultValue: number,
  maxValue: number = 60_000,
): number {
  // info 未提供用默认值
  if (value === undefined || value === null) {
    return defaultValue;
  }
  // info 非法值用默认值
  if (!Number.isFinite(value) || value <= 0) {
    return defaultValue;
  }
  // info 上限钳制
  return Math.min(value, maxValue);
}

// info 判断是否为敏感文件(不可读取)
// info 复用 fetch ssrfGuard 的精神,保护 .env / 私钥等
export function isSensitivePath(basename: string): boolean {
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
