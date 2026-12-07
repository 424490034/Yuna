// info Browser Relay v2 连接通道决策：优先原生消息主机，缺失时保留旧 WebSocket relay 回退
// info 决策只依赖安装与发现状态，便于状态页展示与单测覆盖

/** relay 连接通道 */
export type RelayTransport = 'native' | 'legacy-websocket' | 'none';

/** 通道决策输入 */
export interface RelayTransportInput {
  /** v2 side panel 扩展是否已安装 */
  sidePanelInstalled: boolean;
  /** 原生消息主机是否已注册 */
  nativeHostInstalled: boolean;
  /** 旧 popup 扩展是否仍安装 */
  legacyPopupInstalled: boolean;
  /** relay 发现文件是否可读且进程存活 */
  discoveryAvailable: boolean;
  /** 当前平台是否支持原生消息主机 */
  nativeHostSupported: boolean;
  /** 是否强制使用旧通道（用户或兼容开关） */
  forceLegacy?: boolean;
}

/** 通道决策结果 */
export interface RelayTransportDecision {
  /** 选中的通道 */
  transport: RelayTransport;
  /** 判定原因 */
  reason: string;
  /** 是否使用旧 relay 回退 */
  legacyFallback: boolean;
  /** 建议的用户提示 */
  hint: string;
}

/** 计算 relay 连接通道 */
export function decideRelayTransport(input: RelayTransportInput): RelayTransportDecision {
  if (input.forceLegacy && input.legacyPopupInstalled) {
    return {
      transport: 'legacy-websocket',
      reason: 'legacy-forced',
      legacyFallback: true,
      hint: '已按配置使用旧版 WebSocket 中继。',
    };
  }
  if (input.sidePanelInstalled && input.nativeHostInstalled && input.nativeHostSupported) {
    if (input.discoveryAvailable) {
      return {
        transport: 'native',
        reason: 'native-ready',
        legacyFallback: false,
        hint: 'side panel 扩展将通过原生消息连接中继。',
      };
    }
    return {
      transport: 'none',
      reason: 'native-discovery-missing',
      legacyFallback: input.legacyPopupInstalled,
      hint: input.legacyPopupInstalled
        ? '应用尚未发布中继端点，暂时回退旧版 WebSocket 中继。'
        : '应用尚未发布中继端点，请重启应用后重试。',
    };
  }
  if (input.legacyPopupInstalled) {
    return {
      transport: 'legacy-websocket',
      reason: input.sidePanelInstalled ? 'native-host-missing' : 'legacy-extension',
      legacyFallback: true,
      hint: input.sidePanelInstalled
        ? '原生消息主机未注册，暂时使用旧版 WebSocket 中继。'
        : '当前使用弹出式扩展（兼容模式）连接中继；可选用侧边栏扩展。',
    };
  }
  if (input.sidePanelInstalled && !input.nativeHostInstalled) {
    return {
      transport: 'legacy-websocket',
      reason: 'native-host-missing',
      legacyFallback: true,
      hint: '原生消息主机未注册，侧边栏扩展将通过 WebSocket 回退连接。',
    };
  }
  return {
    transport: 'none',
    reason: 'no-extension',
    legacyFallback: false,
    hint: '未检测到可用的浏览器扩展。',
  };
}
