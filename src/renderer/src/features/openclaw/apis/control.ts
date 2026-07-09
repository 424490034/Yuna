/**
 * Control API Hooks
 * 基于 useRequest 封装的应用控制相关请求 hooks
 * 包含 Gateway 控制 UI、Doctor 诊断等
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 控制查询响应 */
interface ControlQueryResponse {
  /* 主题 */
  theme?: string;
  /* 网关自动启动 */
  gatewayAutoStart?: boolean;
  /* 网关端口 */
  gatewayPort?: number;
  /* 代理启用 */
  proxyEnabled?: boolean;
  /* 代理服务器 */
  proxyServer?: string;
  /* HTTP 代理服务器 */
  proxyHttpServer?: string;
  /* HTTPS 代理服务器 */
  proxyHttpsServer?: string;
  /* 全局代理服务器 */
  proxyAllServer?: string;
  /* 代理绕过规则 */
  proxyBypassRules?: string;
  /* 开发者模式 */
  devModeUnlocked?: boolean;
}

/* 控制编辑参数 */
interface ControlEditParams {
  /* 网关自动启动 */
  gatewayAutoStart?: boolean;
  /* 网关端口 */
  gatewayPort?: number;
  /* 开发者模式 */
  devModeUnlocked?: boolean;
}

/* Doctor 诊断参数 */
interface DoctorParams {
  /* 是否修复 */
  fix?: boolean;
  /* 是否非交互 */
  nonInteractive?: boolean;
}

/* Doctor 诊断响应 */
interface DoctorResponse {
  /* 是否成功 */
  success: boolean;
  /* 诊断结果 */
  result?: {
    checks?: Array<{
      name: string;
      status: 'ok' | 'warning' | 'error';
      message?: string;
      fixed?: boolean;
    }>;
  };
  /* 错误信息 */
  error?: string;
}

/* Gateway 信息响应 */
interface GatewayInfoResponse {
  /* WebSocket URL */
  wsUrl?: string | null;
  /* Token */
  token?: string;
  /* 端口 */
  port?: number;
}

export type {
  ControlQueryResponse,
  ControlEditParams,
  DoctorParams,
  DoctorResponse,
  GatewayInfoResponse,
};

/* 查询控制配置（手动触发） */
export const useControlQuery = () =>
  useRequest<ControlQueryResponse>({
    url: NodeIPCServerUrl.OpenClawControlQuery,
    method: 'get',
  }, { manual: true });

/* 编辑控制配置（手动触发） */
export const useControlEdit = () =>
  useRequest<void, ControlEditParams>({
    url: NodeIPCServerUrl.OpenClawControlEdit,
    method: 'post',
  }, { manual: true });

/* Doctor 诊断（手动触发） */
export const useAppDoctor = () =>
  useRequest<DoctorResponse, DoctorParams>({
    url: NodeIPCServerUrl.OpenClawAppDoctor,
    method: 'post',
  }, { manual: true });

/* 获取 Gateway 信息（手动触发） */
export const useAppGatewayInfo = () =>
  useRequest<GatewayInfoResponse>({
    url: NodeIPCServerUrl.OpenClawAppGatewayInfo,
    method: 'get',
  }, { manual: true });
