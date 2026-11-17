import { ipcMain } from 'electron';
import { isExtensionInstallBrowser, prepareExtensionManifest } from './prepare';
import {
  EXTENSION_INSTALL_CHANNELS,
  type PrepareExtensionManifestRequest,
  type PrepareExtensionManifestResult,
} from './types';

/** 构造失败结果 */
const failed = (reason: string): PrepareExtensionManifestResult => ({
  ok: false,
  browser: null,
  manifestPath: null,
  sourcePath: null,
  name: null,
  version: null,
  reason,
});

/**
 * 处理准备扩展清单请求
 * @param request 原始请求体
 * @returns 准备结果
 */
export const handlePrepareExtensionManifest = async (
  request: unknown,
): Promise<PrepareExtensionManifestResult> => {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    return failed('扩展清单请求格式非法');
  }
  const browser = (request as PrepareExtensionManifestRequest).browser;
  if (!isExtensionInstallBrowser(browser)) {
    return failed('不支持的浏览器类型');
  }
  return prepareExtensionManifest(browser);
};

/** 注册扩展安装 IPC（重复注册时先移除旧 handler） */
export const registerExtensionInstallIpc = (): void => {
  ipcMain.removeHandler(EXTENSION_INSTALL_CHANNELS.prepareManifest);
  ipcMain.handle(
    EXTENSION_INSTALL_CHANNELS.prepareManifest,
    (_event, request: unknown) => handlePrepareExtensionManifest(request),
  );
};
