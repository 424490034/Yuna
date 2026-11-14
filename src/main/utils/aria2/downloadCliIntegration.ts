import { execFile } from 'node:child_process';
import { ipcMain, shell } from 'electron';
import {
  getDownloadCliStatus,
  getDownloadExtensionStatus,
  pathExists,
  resolveDownloadCliDirectory,
  resolveDownloadExtensionDirectory,
  type DownloadCliOpenResult,
  type DownloadCliStatus,
  type DownloadExtensionStatus,
} from './downloadCliStatus';

export type {
  DownloadCliOpenResult,
  DownloadCliStatus,
  DownloadExtensionStatus,
} from './downloadCliStatus';
export type { DownloadCliEndpointPayload } from './cliEndpoint';

/** CLI 集成 IPC 通道 */
export const DOWNLOAD_CLI_CHANNELS = {
  /** 读取 CLI、系统协议与浏览器扩展状态 */
  info: 'download-cli:integration-info',
  /** 打开 CLI 安装目录 */
  openFolder: 'download-cli:open-folder',
  /** 打开浏览器扩展目录 */
  openExtensionFolder: 'download-cli:open-extension-folder',
  /** 打开系统默认应用设置 */
  openProtocolSettings: 'download-cli:open-protocol-settings',
} as const;

/** 系统协议注册状态 */
export interface SystemProtocolStatus {
  /** 当前平台 */
  platform: NodeJS.Platform;
  /** 是否支持检测 */
  supported: boolean;
  /** yuna:// 是否已注册 */
  yuna: boolean | null;
  /** magnet: 是否已注册 */
  magnet: boolean | null;
  /** 系统默认应用设置地址 */
  settingsTarget: string | null;
}

/** 下载中心集成信息 */
export interface DownloadCliIntegrationInfo {
  /** CLI 状态 */
  cli: DownloadCliStatus;
  /** 系统协议状态 */
  protocols: SystemProtocolStatus;
  /** 浏览器扩展状态 */
  extension: DownloadExtensionStatus;
}

/** 查询单个 Windows 协议注册项 */
const queryWindowsProtocol = (scheme: string): Promise<boolean> =>
  new Promise((resolve) => {
    const keys = [`HKCR\\${scheme}`, `HKCU\\Software\\Classes\\${scheme}`];
    let pending = keys.length;
    let found = false;
    keys.forEach((key) => {
      execFile(
        'reg',
        ['query', key, '/ve'],
        { windowsHide: true },
        (error) => {
          if (!error) {
            found = true;
          }
          pending -= 1;
          if (pending === 0) {
            resolve(found);
          }
        },
      );
    });
  });

/** 获取系统协议注册状态 */
export const getSystemProtocolStatus = async (
  options: {
    platform?: NodeJS.Platform;
    query?: (scheme: string) => Promise<boolean>;
  } = {},
): Promise<SystemProtocolStatus> => {
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32') {
    return {
      platform,
      supported: false,
      yuna: null,
      magnet: null,
      settingsTarget: null,
    };
  }
  const query = options.query ?? queryWindowsProtocol;
  const [yuna, magnet] = await Promise.all([query('yuna'), query('magnet')]);
  return {
    platform,
    supported: true,
    yuna,
    magnet,
    settingsTarget: 'ms-settings:defaultapps',
  };
};

/** 获取下载中心集成信息 */
export const getDownloadCliIntegrationInfo =
  async (): Promise<DownloadCliIntegrationInfo> => ({
    cli: getDownloadCliStatus(),
    protocols: await getSystemProtocolStatus(),
    extension: getDownloadExtensionStatus(),
  });

/** 打开 CLI 目录 */
const openDownloadCliFolder = async (): Promise<DownloadCliOpenResult> => {
  const error = await shell.openPath(resolveDownloadCliDirectory());
  return { ok: error.length === 0 };
};

/** 打开浏览器扩展目录 */
const openDownloadExtensionFolder =
  async (): Promise<DownloadCliOpenResult> => {
    const directory = resolveDownloadExtensionDirectory();
    if (!pathExists(directory)) {
      return { ok: false };
    }
    const error = await shell.openPath(directory);
    return { ok: error.length === 0 };
  };

/** 打开系统默认应用设置 */
const openSystemProtocolSettings =
  async (): Promise<DownloadCliOpenResult> => {
    const status = await getSystemProtocolStatus();
    if (!status.settingsTarget) {
      return { ok: false };
    }
    try {
      await shell.openExternal(status.settingsTarget);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  };

/** 注册下载中心 CLI 集成 IPC（重复注册时先移除旧 handler） */
export const registerDownloadCliIntegrationIpc = (): void => {
  const handlers: Array<[string, () => Promise<unknown>]> = [
    [DOWNLOAD_CLI_CHANNELS.info, getDownloadCliIntegrationInfo],
    [DOWNLOAD_CLI_CHANNELS.openFolder, openDownloadCliFolder],
    [DOWNLOAD_CLI_CHANNELS.openExtensionFolder, openDownloadExtensionFolder],
    [DOWNLOAD_CLI_CHANNELS.openProtocolSettings, openSystemProtocolSettings],
  ];
  handlers.forEach(([channel, handler]) => {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, handler);
  });
};
