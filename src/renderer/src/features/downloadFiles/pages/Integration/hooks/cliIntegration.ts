import type {
  DownloadCliIntegrationInfo,
  DownloadCliOpenResult,
  ProtocolActionResponse,
} from '../../../../../../../main/utils/aria2/downloadCliIntegration';
import type {
  ExtensionInstallBrowser,
  PrepareExtensionManifestResult,
} from '../../../../../../../main/utils/downloadBridge/extensionInstall';

/** 准备扩展清单 IPC 通道 */
const EXTENSION_PREPARE_CHANNEL = 'download-cli:prepare-extension-manifest';

/** IPC 通道（与主进程 downloadCliIntegration 保持一致） */
const CLI_CHANNELS = {
  info: 'download-cli:integration-info',
  openFolder: 'download-cli:open-folder',
  openExtensionFolder: 'download-cli:open-extension-folder',
  openProtocolSettings: 'download-cli:open-protocol-settings',
  repairProtocols: 'download-cli:repair-protocols',
  unregisterProtocols: 'download-cli:unregister-protocols',
} as const;

/** 调用主进程集成接口 */
const invoke = async <T>(
  channel: string,
  args: unknown[] = [],
): Promise<T | null> => {
  const ipc = window.electron?.ipcRenderer;
  if (!ipc) {
    return null;
  }
  return (await ipc.invokeMessage(channel, args)) as T;
};

/** 读取 CLI、系统协议与扩展目录状态 */
export const fetchCliIntegrationInfo =
  async (): Promise<DownloadCliIntegrationInfo | null> =>
    invoke<DownloadCliIntegrationInfo>(CLI_CHANNELS.info);

/** 打开 CLI 目录 */
export const openCliFolder = async (): Promise<DownloadCliOpenResult> =>
  (await invoke<DownloadCliOpenResult>(CLI_CHANNELS.openFolder)) ?? {
    ok: false,
  };

/** 打开浏览器扩展目录 */
export const openExtensionFolder = async (): Promise<DownloadCliOpenResult> =>
  (await invoke<DownloadCliOpenResult>(CLI_CHANNELS.openExtensionFolder)) ?? {
    ok: false,
  };

/** 打开系统默认应用设置 */
export const openProtocolSettings =
  async (): Promise<DownloadCliOpenResult> =>
    (await invoke<DownloadCliOpenResult>(CLI_CHANNELS.openProtocolSettings)) ?? {
      ok: false,
    };

/** 准备标准扩展清单 */
export const prepareExtensionManifest = async (
  browser: ExtensionInstallBrowser,
): Promise<PrepareExtensionManifestResult | null> =>
  invoke<PrepareExtensionManifestResult>(EXTENSION_PREPARE_CHANNEL, [
    { browser },
  ]);

/** 修复协议注册 */
export const repairProtocolRegistration =
  async (): Promise<ProtocolActionResponse | null> =>
    invoke<ProtocolActionResponse>(CLI_CHANNELS.repairProtocols);

/** 取消协议注册 */
export const unregisterProtocolRegistration =
  async (): Promise<ProtocolActionResponse | null> =>
    invoke<ProtocolActionResponse>(CLI_CHANNELS.unregisterProtocols);

/** 通过系统浏览器打开扩展商店或外部地址 */
export const openExtensionStoreUrl = async (url: string): Promise<boolean> => {
  try {
    if (window.electron?.openExternal) {
      await window.electron.openExternal(url);
      return true;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
};

/** 复制文本到剪贴板 */
export const copyIntegrationText = async (text: string): Promise<boolean> => {
  const clipboard = window.electron?.clipboard;
  if (clipboard?.writeText) {
    clipboard.writeText(text);
    return true;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};
