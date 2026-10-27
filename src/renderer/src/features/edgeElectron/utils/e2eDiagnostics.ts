// info Edge Electron E2E 诊断：仅消费 yuna 线程探针，旧 Edge 会话 id 作为兼容字段保留
import type { EdgeYunaProbeSnapshot } from '../../edge/components/AiSidebar/utils/edgeYunaProbe';

// info 诊断输入
export interface EdgeE2EDiagnosticsInput {
  // info yuna 线程探针快照
  probe: EdgeYunaProbeSnapshot;
  // info 统一流发送槽是否已注册
  senderReady: boolean;
}

// info 诊断输出（字段名兼容既有 data-yuna-e2e-diag）
export interface EdgeE2EDiagnostics {
  // info 诊断来源（固定 yuna）
  source: 'yuna';
  // info 是否等待回复
  isStreaming: boolean;
  // info 旧 Edge 会话 id（保持既有语义，供既有 harness 定位会话）
  activeSessionId: string;
  // info yuna 线程 id（新增字段，供 yuna 线程消息查询）
  yunaThreadId: string;
  // info 当前线程消息数
  localListLen: number;
  // info 发送槽状态
  senderReady: boolean;
  // info 自动审批是否生效
  autoApprove: boolean;
  // info 未支持的 capabilities 字段
  unsupportedCapabilities: readonly string[];
}

// info 构造 E2E 诊断对象
export function buildEdgeE2EDiagnostics(
  input: EdgeE2EDiagnosticsInput,
): EdgeE2EDiagnostics {
  const { probe, senderReady } = input;
  return {
    source: 'yuna',
    isStreaming: probe.isStreaming,
    activeSessionId: probe.legacySessionId,
    yunaThreadId: probe.yunaThreadId,
    localListLen: probe.messageCount,
    senderReady,
    autoApprove: probe.autoApprove,
    unsupportedCapabilities: probe.unsupportedCapabilities,
  };
}
