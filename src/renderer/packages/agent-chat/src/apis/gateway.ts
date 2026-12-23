// info OpenClaw gateway API hooks（状态/启停/控制台 UI；平移自 openclaw 模块 gateway 路由族）
// info 仅保留编码 CLI 面板消费的四个封装，响应类型按路由信封收窄
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

// info gateway 状态快照（state 驱动运行态判定，snapshot 诊断字段本面板不消费）
export interface GatewayStatus {
  state: 'running' | 'stopped' | 'error' | 'starting' | 'reconnecting';
  port?: number;
  pid?: number;
  error?: string;
  connectedAt?: number;
  uptime?: number;
  version?: string;
}

// info gateway 控制台 UI 响应（success 且 url 存在时新窗口打开）
export interface GatewayControlUiResponse {
  success: boolean;
  url?: string;
  token?: string;
  port?: number;
  error?: string;
}

// info gateway 启停响应
export interface GatewayActionResponse {
  success: boolean;
  error?: string;
}

// info 状态查询（手动触发；handler 返回状态对象本体）
export const useGatewayStatus = () =>
  useRequest<GatewayStatus>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayStatus,
      method: 'post',
    },
    { manual: true },
  );

// info 控制台 UI 信息（手动触发）
export const useGatewayControlUi = () =>
  useRequest<GatewayControlUiResponse>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayControlUI,
      method: 'post',
    },
    { manual: true },
  );

// info 启动 gateway（手动触发）
export const useGatewayStart = () =>
  useRequest<GatewayActionResponse>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayStart,
      method: 'post',
    },
    { manual: true },
  );

// info 停止 gateway（手动触发）
export const useGatewayStop = () =>
  useRequest<GatewayActionResponse>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayStop,
      method: 'post',
    },
    { manual: true },
  );
