import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type {
  ProxySettings,
  ProxyValidationResult,
} from '../../../../aria2/proxy';

/** 校验代理请求 */
export interface ValidateProxyRequest {
  /** 待校验设置 */
  settings?: ProxySettings;
}

type ValidateProxyProps = LogicFuncProps<
  ValidateProxyRequest,
  ProxyValidationResult
>;

/**
 * 校验代理配置与端口连通性
 * @param props 请求
 * @returns 校验结果
 */
export default async function validateProxy({
  requestBody,
}: ValidateProxyProps): Promise<ProxyValidationResult> {
  return Aria2Application.validateProxy(requestBody.body?.settings);
}
