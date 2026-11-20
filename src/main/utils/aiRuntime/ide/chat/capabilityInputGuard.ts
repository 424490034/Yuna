// info 能力工具入参安全校验（主进程侧）：约束模型可控的高风险入参
// info app 为浏览器后端关键字 / CDP 端点 URL / 可执行文件路径（上游 18.19 起只接受字符串）
// info app 为路径时仅允许已安装浏览器的可执行文件（禁止任意可执行文件与目录逃逸）
// info app 为 URL 时仅允许回环地址端点（禁止接入远端调试端口）
// info 校验在进入审批门前完成：不合规入参直接拒绝，不打扰用户审批

import path from 'node:path';

import { BROWSER_APP_KEYWORDS as BROWSER_APP_KEYWORD_LIST } from '../../../ai/tools/ide/capabilityToolCatalog';

/** 浏览器后端关键字（按关键字选择，不涉及本机可执行文件或端点） */
const BROWSER_APP_KEYWORDS = new Set<string>(BROWSER_APP_KEYWORD_LIST);

/** scheme:// 形态（CDP 端点；Windows 盘符 C:\ 不匹配） */
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/** 允许启动的浏览器可执行文件名（去扩展名后小写） */
const ALLOWED_BROWSER_BINARIES = new Set([
  'chrome',
  'chromium',
  'msedge',
  'edge',
  'brave',
  'vivaldi',
  'opera',
  'thorium',
]);

/** 允许接入的调试端点主机名（仅回环） */
const ALLOWED_CDP_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** 入参校验结论 */
export interface CapabilityInputCheck {
  /** 是否通过校验 */
  ok: boolean;
  /** 不通过时的可读原因（面向模型与日志） */
  reason?: string;
}

/** 构造通过的校验结论 */
const PASS: CapabilityInputCheck = { ok: true };

/** 构造不通过的校验结论 */
function reject(reason: string): CapabilityInputCheck {
  return { ok: false, reason };
}

/** 校验待启动的浏览器可执行文件路径（禁止任意可执行文件与目录逃逸） */
export function checkBrowserAppPath(rawPath: unknown): CapabilityInputCheck {
  if (rawPath === undefined || rawPath === null || rawPath === '') {
    return PASS;
  }
  if (typeof rawPath !== 'string') {
    return reject('app 可执行文件路径必须是字符串。');
  }
  const segments = rawPath.split(/[\\/]+/);
  if (segments.includes('..')) {
    return reject('app 可执行文件路径不允许包含上级目录片段。');
  }
  const baseName = path.basename(rawPath).replace(/\.exe$/i, '').toLowerCase();
  if (!ALLOWED_BROWSER_BINARIES.has(baseName)) {
    return reject(`app 仅允许启动已安装的浏览器可执行文件（${[...ALLOWED_BROWSER_BINARIES].join(' / ')}）。`);
  }
  return PASS;
}

/** 校验待接入的调试端点（仅允许回环地址的 http/https 端点） */
export function checkBrowserCdpUrl(rawUrl: unknown): CapabilityInputCheck {
  if (rawUrl === undefined || rawUrl === null || rawUrl === '') {
    return PASS;
  }
  if (typeof rawUrl !== 'string') {
    return reject('app CDP 端点必须是字符串。');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return reject('app CDP 端点必须是合法的 URL。');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return reject('app CDP 端点仅支持 http/https 端点。');
  }
  if (!ALLOWED_CDP_HOSTS.has(parsed.hostname.toLowerCase())) {
    return reject('app CDP 端点仅允许接入本机回环地址的调试端点。');
  }
  return PASS;
}

/** 校验浏览器 app（关键字放行；URL 走端点校验；其余按可执行文件路径校验） */
export function checkBrowserApp(rawApp: unknown): CapabilityInputCheck {
  if (rawApp === undefined || rawApp === null || rawApp === '') {
    return PASS;
  }
  if (typeof rawApp !== 'string') {
    return reject('app 必须是字符串（后端关键字、CDP 端点 URL 或可执行文件路径）。');
  }
  const app = rawApp.trim();
  if (BROWSER_APP_KEYWORDS.has(app)) {
    return PASS;
  }
  if (URL_SCHEME.test(app)) {
    return checkBrowserCdpUrl(app);
  }
  return checkBrowserAppPath(app);
}

/** 校验能力调用的高风险入参（按工具名分派） */
export function checkCapabilityInput(toolName: string, params: unknown): CapabilityInputCheck {
  if (toolName !== 'browser') {
    return PASS;
  }
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return PASS;
  }
  return checkBrowserApp((params as { app?: unknown }).app);
}
