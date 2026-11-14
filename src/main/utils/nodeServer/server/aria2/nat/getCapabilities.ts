import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { NatCapabilities } from '../../../../aria2/settings/types';

type GetNatCapabilitiesProps = LogicFuncProps<
  Record<string, never>,
  NatCapabilities
>;

/** 读取 NAT 协议与诊断能力标记 */
export default async function getNatCapabilities(
  _props: GetNatCapabilitiesProps,
): Promise<NatCapabilities> {
  aria2Logger.info('[Aria2-Server] 读取 NAT 能力');
  return Aria2Application.getNatCapabilities();
}
