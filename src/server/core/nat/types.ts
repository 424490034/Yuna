import type {
  NatCapabilities,
  NatDiagnosticPhase,
  NatDiagnosticsBundle,
  NatDiagnosticsSnapshot,
  NatSettings,
} from '../../../main/utils/aria2/settings/types';
import type { NatDiagnosticsPersistedState } from '../../../main/utils/aria2/natDiagnostics/persistence';
import type {
  NatEnginePorts,
  NatMappingStatusView,
  PortCheckFn,
  StunProbeFn,
} from '../../../main/utils/aria2/natDiagnostics/types';

export type {
  NatCapabilities,
  NatDiagnosticPhase,
  NatDiagnosticsBundle,
  NatDiagnosticsSnapshot,
  NatEnginePorts,
  NatMappingStatusView,
  NatSettings,
  PortCheckFn,
  StunProbeFn,
};

export type { NatDiagnosticsPersistedState };

/** NAT 状态查询结果 */
export interface NatStatusView {
  /** 当前 NAT 设置 */
  settings: NatSettings;
  /** 引擎端口与运行状态 */
  engine: NatEnginePorts;
  /** 端口映射运行时状态 */
  mapping: NatMappingStatusView;
  /** 诊断阶段 */
  phase: NatDiagnosticPhase;
  /** 能力声明 */
  capabilities: NatCapabilities;
}

/** NAT 映射刷新结果 */
export interface NatRefreshResult {
  /** 刷新时间 */
  remappedAt: number;
  /** 引擎端口与运行状态 */
  engine: NatEnginePorts;
  /** 端口映射运行时状态 */
  mapping: NatMappingStatusView;
}

/** NAT 服务依赖 */
export interface NatServiceDeps {
  /** 读取 NAT 设置 */
  getSettings: () => NatSettings;
  /** 读取引擎端口与运行状态 */
  getEngine: () => NatEnginePorts;
  /** 读取端口映射状态 */
  getMappingStatus: () => NatMappingStatusView;
  /** 触发端口映射刷新 */
  remap: () => Promise<void>;
  /** STUN 探测实现，缺省使用桌面 STUN 探测 */
  probeStun?: StunProbeFn;
  /** 端口可达性检查实现 */
  checkPort?: PortCheckFn;
  /** 时钟 */
  now?: () => number;
  /** 持久化诊断状态 */
  persist?: (state: NatDiagnosticsPersistedState) => void;
  /** 启动时恢复的诊断状态 */
  initialState?: NatDiagnosticsPersistedState | null;
}
