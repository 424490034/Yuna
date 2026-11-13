import type {
  BridgeHealthInfo,
  PairStatusResult,
  TrustedClientInfo,
} from '../../../../../../main/utils/downloadBridge/types';
import type { DownloadCliIntegrationInfo } from '../../../../../../main/utils/aria2/downloadCliIntegration';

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
  | 'open-cli'
  | 'open-extension'
  | 'open-protocols';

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
  /** 打开系统默认应用设置 */
  onOpenProtocolSettings: () => void;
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
