import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  ProxySettings,
  ProxyValidationResult,
} from '../../../../main/utils/aria2/proxy';
import { redactProxyUrl } from '../../../../main/utils/aria2/proxy/serializers';
import type { ImportSystemProxyResponse } from '../../../../main/utils/nodeServer/server/aria2/config/importSystemProxy';
import type { GetAppliedProxyResponse } from '../../../../main/utils/nodeServer/server/aria2/config/getAppliedProxy';
import type { ValidateProxyRequest } from '../../../../main/utils/nodeServer/server/aria2/config/validateProxy';

export type {
  ProxySettings,
  ProxyValidationResult,
  ImportSystemProxyResponse,
  GetAppliedProxyResponse,
  ValidateProxyRequest,
};
export { redactProxyUrl };

/** 导入系统代理 */
export const useImportSystemProxy = () =>
  useRequest<ImportSystemProxyResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2ProxyImportSystem,
      method: 'post',
      data: null,
    },
    { manual: true },
  );

/** 校验代理配置 */
export const useValidateProxy = () =>
  useRequest<ProxyValidationResult, ValidateProxyRequest>(
    {
      url: NodeIPCServerUrl.Aria2ProxyValidate,
      method: 'post',
      data: {},
    },
    { manual: true },
  );

/** 读取已应用代理 */
export const useGetAppliedProxy = (manual = false) =>
  useRequest<GetAppliedProxyResponse, null>(
    {
      url: NodeIPCServerUrl.Aria2ProxyGetApplied,
      method: 'post',
    },
    { manual },
  );
