/**
 * 本地模型网关身份桥接（读取存储）
 *
 * 直连 provider 账号的对话链路默认只读 IDE 设置里的 providerIdentity；
 * 本地模型网关按模型配置的 providerIdentity（如 opencode-go）此前不会被采用，
 * 导致请求身份与网关配置不一致。本模块把网关的按模型身份映射为 IDE 身份预设，
 * 供无 IDE 显式覆盖时兜底使用。
 */

import { loadLocalModelGatewayConfigs } from '../../gateway/localGateway/localGatewayConfigStore';
import type { ProviderIdentitySettings } from './providerIdentityRuntime';
import {
  collectModelIdCandidates,
  pickGatewayIdentityForModel,
} from './providerIdentityGatewayCore';

/**
 * 解析模型条目对应的网关身份配置（读取本地网关存储）
 * @param entry 模型条目
 * @returns IDE 身份配置；无可用映射返回 undefined
 */
export function resolveGatewayIdentityOverride(entry: {
  id: string;
  requestName?: string;
  displayName?: string;
}): ProviderIdentitySettings | undefined {
  try {
    const configs = loadLocalModelGatewayConfigs();
    return pickGatewayIdentityForModel(collectModelIdCandidates(entry), configs);
  } catch {
    return undefined;
  }
}
