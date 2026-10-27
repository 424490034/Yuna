// info Edge yuna 诊断探针：把嵌入会话的线程/流式状态暴露给 Edge Electron E2E 诊断
// info 替代旧 useEdgeConversationSessions 的 activeSessionId / unifiedStreamSending 读取

// info 探针快照（yuna 线程/流式状态 + 旧 Edge 会话 id 临时兼容字段）
export interface EdgeYunaProbeSnapshot {
  // info 旧 Edge 会话 id（E2E harness 既有 /edge/ai/sessions/get 查询沿用）
  legacySessionId: string;
  // info 当前 yuna 线程 id（新诊断字段）
  yunaThreadId: string;
  // info 是否等待模型回复
  isStreaming: boolean;
  // info 当前线程消息数
  messageCount: number;
  // info 当前线程是否处于自动审批（permissionMode=auto）
  autoApprove: boolean;
  // info 最近一次发送中未支持的 capabilities 字段
  unsupportedCapabilities: readonly string[];
}

// info 空快照（未挂载面板时的诊断基线）
const EMPTY_SNAPSHOT: EdgeYunaProbeSnapshot = {
  legacySessionId: '',
  yunaThreadId: '',
  isStreaming: false,
  messageCount: 0,
  autoApprove: false,
  unsupportedCapabilities: [],
};

// info 当前快照（模块级单例，页面与 Edge Electron 共享同一渲染进程实例）
let currentSnapshot: EdgeYunaProbeSnapshot = EMPTY_SNAPSHOT;

// info 当前快照属主（防旧面板卸载时误清空新面板）
let currentOwner: object | null = null;

// info 写入快照（由 Edge 侧栏宿主每次渲染后调用）
export function setEdgeYunaProbe(owner: object, snapshot: EdgeYunaProbeSnapshot): void {
  currentOwner = owner;
  currentSnapshot = {
    ...snapshot,
    unsupportedCapabilities: [...snapshot.unsupportedCapabilities],
  };
}

// info 清空快照（仅属主可清）
export function clearEdgeYunaProbe(owner: object): void {
  if (currentOwner !== owner) {
    return;
  }
  currentOwner = null;
  currentSnapshot = EMPTY_SNAPSHOT;
}

// info 读取当前快照（E2E 诊断同步读取，不触发渲染）
export function readEdgeYunaProbe(): EdgeYunaProbeSnapshot {
  return currentSnapshot;
}

// info 测试复位
export function resetEdgeYunaProbeForTests(): void {
  currentOwner = null;
  currentSnapshot = EMPTY_SNAPSHOT;
}
