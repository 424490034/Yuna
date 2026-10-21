// info 能力工具入参安全校验（主进程侧）：约束模型可控的高风险入参
// info app.path 仅允许已安装浏览器的可执行文件（禁止任意可执行文件与目录逃逸）
// info app.cdp_url 仅允许回环地址端点（禁止接入远端调试端口）
// info 校验在进入审批门前完成：不合规入参直接拒绝，不打扰用户审批

import path from 'node:path';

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

/** 读取浏览器应用模式子参数（非法结构返回空对象） */
function readAppParams(params: unknown): Record<string, unknown> {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return {};
  }
  const app = (params as { app?: unknown }).app;
  if (!app || typeof app !== 'object' || Array.isArray(app)) {
    return {};
  }
  return app as Record<string, unknown>;
}

/** 校验待启动的浏览器可执行文件路径（禁止任意可执行文件与目录逃逸） */
export function checkBrowserAppPath(rawPath: unknown): CapabilityInputCheck {
  if (rawPath === undefined || rawPath === null || rawPath === '') {
    return PASS;
  }
  if (typeof rawPath !== 'string') {
    return reject('app.path 必须是字符串。');
  }
  const segments = rawPath.split(/[\\/]+/);
  if (segments.includes('..')) {
    return reject('app.path 不允许包含上级目录片段。');
  }
  const baseName = path.basename(rawPath).replace(/\.exe$/i, '').toLowerCase();
  if (!ALLOWED_BROWSER_BINARIES.has(baseName)) {
    return reject(`app.path 仅允许启动已安装的浏览器可执行文件（${[...ALLOWED_BROWSER_BINARIES].join(' / ')}）。`);
  }
  return PASS;
}

/** 校验待接入的调试端点（仅允许回环地址的 http/https 端点） */
export function checkBrowserCdpUrl(rawUrl: unknown): CapabilityInputCheck {
  if (rawUrl === undefined || rawUrl === null || rawUrl === '') {
    return PASS;
  }
  if (typeof rawUrl !== 'string') {
    return reject('app.cdp_url 必须是字符串。');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return reject('app.cdp_url 必须是合法的 URL。');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return reject('app.cdp_url 仅支持 http/https 端点。');
  }
  if (!ALLOWED_CDP_HOSTS.has(parsed.hostname.toLowerCase())) {
    return reject('app.cdp_url 仅允许接入本机回环地址的调试端点。');
  }
  return PASS;
}

/** 校验能力调用的高风险入参（按工具名分派） */
export function checkCapabilityInput(toolName: string, params: unknown): CapabilityInputCheck {
  if (toolName !== 'browser') {
    return PASS;
  }
  const app = readAppParams(params);
  const pathCheck = checkBrowserAppPath(app.path);
  if (!pathCheck.ok) {
    return pathCheck;
  }
  return checkBrowserCdpUrl(app.cdp_url);
}
