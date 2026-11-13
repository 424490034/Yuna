import type {
  BridgeHealthInfo,
  PairStatusResult,
  TrustedClientInfo,
} from '../../../../../../main/utils/downloadBridge/types';

/** 扩展集成视图属性 */
export interface IntegrationViewProps {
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
