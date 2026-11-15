// info 原生消息主机检查：默认结构断言，显式开启后执行安装/卸载功能腿且始终清理
import * as fs from 'node:fs';
import type { AppBridgeClient } from './appBridgeClient';
import type { BrowserKind } from './types';
import type {
  NativeHostBrowser,
  NativeHostManifest,
  NativeHostStatus,
} from '../../../src/main/utils/downloadBridge/nativeHost/types';

// info 主机名称
const HOST_NAME = 'com.yuna.download_host';

// info 协议版本
const PROTOCOL_VERSION = 1;

// info 检查结果
export interface NativeHostCheckResult {
  // info 当前状态
  status: NativeHostStatus;
  // info 已安装浏览器
  installed: string[];
  // info 已卸载浏览器
  removed: string[];
  // info 兼容性提示
  warnings: string[];
}

// info 浏览器种类映射到原生主机浏览器
function toNativeBrowser(browser: BrowserKind): NativeHostBrowser {
  return browser === 'firefox' ? 'firefox' : browser === 'edge' ? 'edge' : 'chrome';
}

// info 断言状态结构完整
function assertStructure(status: NativeHostStatus): void {
  if (status.hostName !== HOST_NAME) {
    throw new Error(`主机名称异常：${status.hostName}`);
  }
  if (status.protocolVersion !== PROTOCOL_VERSION) {
    throw new Error(`协议版本异常：${status.protocolVersion}`);
  }
  if (!status.installDirectory || !status.launcherPath) {
    throw new Error('安装目录或启动器路径缺失');
  }
  if (!['cmd', 'exe', 'sh'].includes(status.launcherKind)) {
    throw new Error(`启动器类型异常：${status.launcherKind}`);
  }
  if (!Array.isArray(status.warnings)) {
    throw new Error('兼容性提示不是数组');
  }
  const names = status.browsers.map((item) => item.browser);
  for (const name of ['chrome', 'edge', 'firefox'] as const) {
    if (!names.includes(name)) {
      throw new Error(`缺少浏览器状态：${name}`);
    }
  }
  for (const item of status.browsers) {
    if (!item.manifestPath) {
      throw new Error(`${item.browser} 清单路径缺失`);
    }
    if (!Array.isArray(item.extensionIds)) {
      throw new Error(`${item.browser} 扩展标识不是数组`);
    }
  }
}

// info 读取并校验生成的清单
function assertManifest(
  manifestPath: string,
  browser: NativeHostBrowser,
  extensionId: string,
): void {
  const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('原生主机清单格式异常');
  }
  const manifest = parsed as NativeHostManifest;
  if (manifest.name !== HOST_NAME || manifest.type !== 'stdio' || !manifest.path) {
    throw new Error('原生主机清单关键字段异常');
  }
  if (browser === 'firefox') {
    if (!manifest.allowed_extensions?.includes(extensionId)) {
      throw new Error('Firefox 清单未包含扩展标识');
    }
    return;
  }
  const origin = `chrome-extension://${extensionId}`;
  if (!manifest.allowed_origins?.some((item) => item.startsWith(origin))) {
    throw new Error('Chromium 清单未包含扩展来源');
  }
}

/**
 * 运行原生主机检查
 * @param input 检查参数
 * @returns 检查结果
 */
export async function runNativeHostCheck(input: {
  client: AppBridgeClient;
  browser: BrowserKind;
  extensionId?: string;
  functional: boolean;
}): Promise<NativeHostCheckResult> {
  const status = await input.client.nativeHostStatus();
  assertStructure(status);
  if (!input.functional) {
    return { status, installed: [], removed: [], warnings: status.warnings };
  }
  if (!input.extensionId) {
    throw new Error('功能腿缺少扩展标识');
  }
  const browser = toNativeBrowser(input.browser);
  const extensionIds: Partial<Record<NativeHostBrowser, string[]>> = {};
  extensionIds[browser] = [input.extensionId];
  let installed: string[] = [];
  let removed: string[] = [];
  let uninstallError: unknown = null;
  try {
    const result = await input.client.nativeHostInstall({
      browsers: [browser],
      extensionIds,
    });
    if (!result.ok) {
      throw new Error(result.reason ?? '原生主机安装失败');
    }
    installed = result.installed;
    const after = await input.client.nativeHostStatus();
    const entry = after.browsers.find((item) => item.browser === browser);
    if (!entry || !entry.registered || !entry.manifestExists) {
      throw new Error('安装后登记或清单缺失');
    }
    if (!entry.extensionIds.includes(input.extensionId)) {
      throw new Error('安装后清单未登记扩展标识');
    }
    assertManifest(entry.manifestPath, browser, input.extensionId);
  } finally {
    try {
      const result = await input.client.nativeHostUninstall([browser]);
      removed = result.removed;
    } catch (error) {
      uninstallError = error;
    }
  }
  if (uninstallError) {
    throw uninstallError;
  }
  return { status, installed, removed, warnings: status.warnings };
}
