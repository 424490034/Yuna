import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type {
  AppliedProxySnapshot,
  ProxyCapabilities,
  ProxySettings,
} from '../../../../aria2/proxy';
import type { Socks5BridgeStatus } from '../../../../aria2/core/Socks5Bridge';

/** 已应用代理响应 */
export interface GetAppliedProxyResponse {
  /** 持久化设置 */
  settings: ProxySettings;
  /** 当前实际生效设置 */
  active: ProxySettings | null;
  /** 已应用快照 */
  snapshot: AppliedProxySnapshot | null;
  /** 能力标记 */
  capabilities: ProxyCapabilities;
  /** 桥接状态 */
  bridge: Socks5BridgeStatus | null;
}

type GetAppliedProxyProps = LogicFuncProps<
  Record<string, never>,
  GetAppliedProxyResponse
>;

/**
 * 读取已应用代理
 * @returns 已应用代理信息
 */
export default async function getAppliedProxy(
  _props: GetAppliedProxyProps,
): Promise<GetAppliedProxyResponse> {
  return Aria2Application.getAppliedProxy();
}
