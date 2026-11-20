import type {
  BridgeHealthInfo,
  PairStatusResult,
  TrustedClientInfo,
} from '../../../../../../main/utils/downloadBridge/types';
import type { DownloadCliIntegrationInfo } from '../../../../../../main/utils/aria2/downloadCliIntegration';
import type {
  NativeHostBrowser,
  NativeHostStatus,
} from '../../../../../../main/utils/downloadBridge/nativeHost/types';
import type { DesktopIntegrationStatus } from '../../../../../../main/utils/downloadBridge/desktopIntegration/types';
import type { ExtensionInstallBrowser } from '../../../../../../main/utils/downloadBridge/extensionInstall';
import type { NativeHostIdForm } from './hooks/useNativeHost';

/** CLI 信息 */
export type IntegrationCliInfo = DownloadCliIntegrationInfo['cli'];

/** 系统协议信息 */
export type IntegrationProtocolInfo = DownloadCliIntegrationInfo['protocols'];

/** 浏览器扩展信息 */
export type IntegrationExtensionInfo =
  DownloadCliIntegrationInfo['extension'];

/** CLI 集成操作标识 */
export type CliIntegrationAction =
  | 'refresh'
  | 'copy-cli'
  | 'copy-extension'
  | 'copy-extension-id'
  | 'open-cli'
  | 'open-extension'
  | 'open-protocols'
  | 'install-extension'
  | 'prepare-chrome'
  | 'prepare-firefox'
  | 'repair-protocols'
  | 'unregister-protocols';

/** 原生消息主机卡片属性 */
export interface NativeHostCardProps {
  /** 主机状态 */
  status: NativeHostStatus | null;
  /** 扩展标识表单 */
  ids: NativeHostIdForm;
  /** 状态加载中 */
  loading: boolean;
  /** 安装加载中 */
  installLoading: boolean;
  /** 卸载加载中 */
  uninstallLoading: boolean;
  /** 操作提示 */
  message: { text: string; error: boolean } | null;
  /** 刷新状态 */
  onRefresh: () => void;
  /** 安装或更新 */
  onInstall: () => void;
  /** 卸载 */
  onUninstall: () => void;
  /** 更新浏览器扩展标识 */
  onIdChange: (browser: NativeHostBrowser, value: string) => void;
}

/** Linux 桌面集成卡片属性 */
export interface DesktopIntegrationCardProps {
  /** 桌面集成状态 */
  status: DesktopIntegrationStatus | null;
  /** 状态加载中 */
  loading: boolean;
  /** 安装加载中 */
  installLoading: boolean;
  /** 卸载加载中 */
  uninstallLoading: boolean;
  /** 操作提示 */
  message: { text: string; error: boolean } | null;
  /** 刷新状态 */
  onRefresh: () => void;
  /** 安装桌面集成 */
  onInstall: () => void;
  /** 卸载桌面集成 */
  onUninstall: () => void;
}

/** 扩展集成视图属性 */
export interface IntegrationViewProps {
  /** CLI 与系统协议集成信息 */
  cliIntegration: DownloadCliIntegrationInfo | null;
  /** CLI 集成信息加载中 */
  cliIntegrationLoading: boolean;
  /** 当前进行中的 CLI 集成操作 */
  cliIntegrationAction: CliIntegrationAction | null;
  /** 刷新 CLI 集成信息 */
  onRefreshCliIntegration: () => void;
  /** 复制 CLI 命令 */
  onCopyCliCommand: () => void;
  /** 打开 CLI 目录 */
  onOpenCliFolder: () => void;
  /** 复制扩展目录 */
  onCopyExtensionPath: () => void;
  /** 打开扩展目录 */
  onOpenExtensionFolder: () => void;
  /** 安装或更新浏览器扩展 */
  onInstallExtension?: () => void;
  /** 打开系统默认应用设置 */
  onOpenProtocolSettings: () => void;
  /** 准备标准扩展清单 */
  onPrepareManifest?: (browser: ExtensionInstallBrowser) => void;
  /** 复制扩展 ID */
  onCopyExtensionId?: (extensionId: string) => void;
  /** 自动填入原生主机扩展 ID */
  onApplyDetectedIds?: () => void;
  /** 打开扩展商店 */
  onOpenExtensionStore?: (url: string) => void;
  /** 修复协议注册 */
  onRepairProtocols?: () => void;
  /** 取消协议注册 */
  onUnregisterProtocols?: () => void;
  /** 原生消息主机状态 */
  nativeHost: NativeHostStatus | null;
  /** 原生消息主机加载中 */
  nativeHostLoading: boolean;
  /** 原生消息主机安装中 */
  nativeHostInstallLoading: boolean;
  /** 原生消息主机卸载中 */
  nativeHostUninstallLoading: boolean;
  /** 原生消息主机扩展标识 */
  nativeHostIds: NativeHostIdForm;
  /** 原生消息主机提示 */
  nativeHostMessage: { text: string; error: boolean } | null;
  /** 刷新原生消息主机 */
  onRefreshNativeHost: () => void;
  /** 安装原生消息主机 */
  onInstallNativeHost: () => void;
  /** 卸载原生消息主机 */
  onUninstallNativeHost: () => void;
  /** 更新浏览器扩展标识 */
  onNativeHostIdChange: (browser: NativeHostBrowser, value: string) => void;
  /** Linux 桌面集成状态 */
  desktopIntegration: DesktopIntegrationStatus | null;
  /** 桌面集成加载中 */
  desktopIntegrationLoading: boolean;
  /** 桌面集成安装中 */
  desktopIntegrationInstallLoading: boolean;
  /** 桌面集成卸载中 */
  desktopIntegrationUninstallLoading: boolean;
  /** 桌面集成提示 */
  desktopIntegrationMessage: { text: string; error: boolean } | null;
  /** 刷新桌面集成 */
  onRefreshDesktopIntegration: () => void;
  /** 安装桌面集成 */
  onInstallDesktopIntegration: () => void;
  /** 卸载桌面集成 */
  onUninstallDesktopIntegration: () => void;
  /** 桥接状态 */
  health: BridgeHealthInfo | null;
  /** 可信扩展列表 */
  clients: TrustedClientInfo[];
  /** 列表或状态加载中 */
  loading: boolean;
  /** 配对开始加载中 */
  pairLoading: boolean;
  /** 配对确认加载中 */
  pairActionLoading: boolean;
  /** 撤销加载中 */
  revokeLoading: boolean;
  /** 当前配对状态 */
  pair: PairStatusResult | null;
  /** 待撤销的客户端 */
  revokeTarget: TrustedClientInfo | null;
  /** 消息提示 */
  message: string | null;
  /** 是否错误消息 */
  messageError: boolean;
  /** 刷新状态与列表 */
  onRefresh: () => void;
  /** 生成配对码 */
  onStartPair: () => void;
  /** 批准配对 */
  onApprove: () => void;
  /** 拒绝配对 */
  onDeny: () => void;
  /** 请求撤销 */
  onRequestRevoke: (client: TrustedClientInfo) => void;
  /** 取消撤销 */
  onCancelRevoke: () => void;
  /** 确认撤销 */
  onConfirmRevoke: () => void;
  /** 窗口容器标识 */
  containerId: string;
}
