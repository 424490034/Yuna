import { useRequest } from '../../../hooks/useRequest';

// info Gateway生命周期状态
type GatewayLifecycleState =
  | 'stopped'
  | 'starting'
  | 'running'
  | 'error'
  | 'reconnecting';

// info Gateway运行状态信息
type GatewayStatus = {
  // info 当前生命周期状态
  state: GatewayLifecycleState;
  // info 网关端口
  port: number;
  // info 进程ID
  pid?: number;
  // info 运行时长（毫秒）
  uptime?: number;
  // info 错误信息
  error?: string;
  // info 连接建立时间
  connectedAt?: number;
  // info Gateway版本
  version?: string;
  // info 重连尝试次数
  reconnectAttempts?: number;
  // info Gateway内部子系统是否已就绪
  gatewayReady?: boolean;
};

// info Gateway状态查询响应（包含状态与能力快照）
type OpenClawGatewayStatusResponse = GatewayStatus & {
  // info 能力快照信息
  snapshot: Record<string, unknown>;
};

// info 查询OpenClaw网关状态
export const useOpenClawGatewayStatus = () =>
  useRequest<OpenClawGatewayStatusResponse>(
    {
      url: '/openclaw/gateway/status',
      method: 'post',
    },
    {
      manual: true,
    },
  );
