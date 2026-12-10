// info 本地模型网关视图构造：合并持久化配置、运行时状态与可用网卡

import type {
  LocalModelGatewayConfig,
  LocalModelGatewayRuntimeStatus,
  LocalModelGatewayView,
} from '../../../../../shared/ide/localModelGateway';

// info 构造列表视图
export function buildGatewayView(
  config: LocalModelGatewayConfig,
  running: boolean,
  status: LocalModelGatewayRuntimeStatus | undefined,
  availableHosts: string[],
): LocalModelGatewayView {
  const resolved = status ?? {
    running,
    starting: false,
    providers: {},
    anchors: {},
  };
  return {
    ...config,
    status: { ...resolved, running },
    availableHosts,
  };
}
