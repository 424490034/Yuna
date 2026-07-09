import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

import type {
  DeviceListResponse,
  DeviceApproveResponse,
  DeviceApproveRequest,
  DeviceRejectResponse,
  DeviceRejectRequest,
} from '../types/device';

export type {
  DeviceListResponse,
  DeviceApproveResponse,
  DeviceApproveRequest,
  DeviceRejectResponse,
  DeviceRejectRequest,
};

/** Exec security 配置值 */
export type ExecSecurityLevel = 'deny' | 'allowlist' | 'full';

/** Exec security 配置响应 */
export interface ExecSecurityResponse {
  success: boolean;
  security?: ExecSecurityLevel;
  error?: string;
}

/** Exec security 配置请求 */
export interface ExecSecurityRequest {
  security: ExecSecurityLevel;
}

/**
 * 查询设备列表
 * 获取待审批和已配对的设备列表
 */
export const useDeviceList = () =>
  useRequest<DeviceListResponse>({
    url: NodeIPCServerUrl.OpenClawDevicesList,
    method: 'get',
  });

/**
 * 批准设备配对请求
 * @returns 审批操作响应
 */
export const useDeviceApprove = () =>
  useRequest<DeviceApproveResponse, DeviceApproveRequest>(
    {
      url: NodeIPCServerUrl.OpenClawDevicesApprove,
      method: 'post',
    },
    { manual: true },
  );

/**
 * 拒绝设备配对请求
 * @returns 拒绝操作响应
 */
export const useDeviceReject = () =>
  useRequest<DeviceRejectResponse, DeviceRejectRequest>(
    {
      url: NodeIPCServerUrl.OpenClawDevicesReject,
      method: 'post',
    },
    { manual: true },
  );

/**
 * 获取当前 exec security 配置
 */
export const useExecSecurityGet = () =>
  useRequest<ExecSecurityResponse>(
    {
      url: NodeIPCServerUrl.OpenClawDevicesExecSecurity,
      method: 'get',
    },
    { manual: true },
  );

/**
 * 设置 exec security 配置
 */
export const useExecSecuritySet = () =>
  useRequest<ExecSecurityResponse, ExecSecurityRequest>(
    {
      url: NodeIPCServerUrl.OpenClawDevicesExecSecurity,
      method: 'post',
    },
    { manual: true },
  );
