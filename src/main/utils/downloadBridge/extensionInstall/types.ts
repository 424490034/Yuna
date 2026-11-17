/** 浏览器扩展安装目标 */
export type ExtensionInstallBrowser = 'chrome' | 'edge' | 'firefox';

/** 准备扩展清单请求 */
export interface PrepareExtensionManifestRequest {
  /** 目标浏览器 */
  browser: ExtensionInstallBrowser;
}

/** 准备扩展清单结果 */
export interface PrepareExtensionManifestResult {
  /** 是否成功 */
  ok: boolean;
  /** 目标浏览器 */
  browser: ExtensionInstallBrowser | null;
  /** 生成的 manifest.json 路径 */
  manifestPath: string | null;
  /** 源清单路径 */
  sourcePath: string | null;
  /** 清单名称 */
  name: string | null;
  /** 清单版本 */
  version: string | null;
  /** 失败原因 */
  reason?: string;
}

/** 扩展安装 IPC 通道 */
export const EXTENSION_INSTALL_CHANNELS = {
  /** 准备标准 manifest.json */
  prepareManifest: 'download-cli:prepare-extension-manifest',
} as const;
