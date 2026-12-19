import { getPublicApiBaseURL } from '../../../setupAxios';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import { request } from '../../utils/request';
import type { TotpStatusResponse } from '../../../../main/utils/nodeServer/server/auth/status';
import type {
  ValidateTotpRequest,
  ValidateTotpResponse,
} from '../../../../main/utils/nodeServer/server/auth/validate';
import type {
  CreateTotpBindRequest,
  CreateTotpBindResponse,
} from '../../../../main/utils/nodeServer/server/auth/createBind';
import type { VerifyTotpBindRequest } from '../../../../main/utils/nodeServer/server/auth/verifyBind';
import type { ListTotpBindsResponse } from '../../../../main/utils/nodeServer/server/auth/listBinds';
import type { DeleteTotpBindRequest } from '../../../../main/utils/nodeServer/server/auth/deleteBind';

// info 判断是否为外部浏览器环境（manage 页无 window.electron，主入口浏览器模式由 browserMock 标记）
export const isExternalBrowserEnvironment = (): boolean =>
  typeof window !== 'undefined' &&
  (!window.electron || window.electron.platform === 'browser');
const isExternalBrowser = isExternalBrowserEnvironment;

// info TOTP 状态/验证端点为根路径公开接口（不经过 localNetworkCheck 与 totpGateway）
// info 外部浏览器访问时与页面同口径，避免 getPublicApiBaseURL 回退 localhost 导致局域网 IP 访问失败
const buildTotpApiUrl = (url: NodeIPCServerUrl) => {
  if (isExternalBrowser()) {
    return `${window.location.origin}${url}`;
  }
  return `${getPublicApiBaseURL()}${url}`;
};

/** 查询 TOTP 状态（公开接口，检测是否需要验证） */
export const useTotpStatus = () =>
  useRequest<TotpStatusResponse>({
    url: buildTotpApiUrl(NodeIPCServerUrl.AuthTotpStatus),
    method: 'get',
  });

/** 外部访问 TOTP 验证（公开接口，验证通过后颁发 Cookie） */
export const useTotpValidate = () =>
  useRequest<ValidateTotpResponse, ValidateTotpRequest>(
    {
      url: buildTotpApiUrl(NodeIPCServerUrl.AuthTotpValidate),
      method: 'post',
    },
    {
      manual: true,
      withAuth: false,
    },
  );

/** 创建 TOTP 绑定（内部接口，生成 Secret + 二维码） */
export const useTotpCreateBind = () =>
  useRequest<CreateTotpBindResponse, CreateTotpBindRequest>(
    {
      url: NodeIPCServerUrl.AuthTotpBind,
      method: 'post',
    },
    {
      manual: true,
    },
  );

/** 验证 TOTP 绑定码（内部接口，确认后激活绑定） */
export const useTotpVerifyBind = () =>
  useRequest<{ success: boolean }, VerifyTotpBindRequest>(
    {
      url: NodeIPCServerUrl.AuthTotpBindVerify,
      method: 'post',
    },
    {
      manual: true,
    },
  );

/** 获取 TOTP 绑定列表（内部接口） */
export const useTotpBinds = () =>
  useRequest<ListTotpBindsResponse>({
    url: NodeIPCServerUrl.AuthTotpBinds,
    method: 'get',
  });

/** 删除 TOTP 绑定（内部接口） */
export const useTotpDeleteBind = () =>
  useRequest<{ success: boolean }, DeleteTotpBindRequest>(
    {
      url: NodeIPCServerUrl.AuthTotpBindDelete,
      method: 'post',
    },
    {
      manual: true,
    },
  );

/** 直接请求：查询 TOTP 状态（公开接口，用于 hook 外调用） */
export function totpStatus() {
  return request<TotpStatusResponse>({
    url: buildTotpApiUrl(NodeIPCServerUrl.AuthTotpStatus),
    method: 'get',
  });
}

/** 直接请求：外部访问 TOTP 验证（公开接口，用于 hook 外调用） */
export function totpValidate(data: ValidateTotpRequest) {
  return request<ValidateTotpResponse>({
    url: buildTotpApiUrl(NodeIPCServerUrl.AuthTotpValidate),
    method: 'post',
    data,
  });
}