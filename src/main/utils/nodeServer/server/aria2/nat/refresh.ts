import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { Aria2NatStatus } from '../../../../aria2/types/monitor';

type RefreshNatMappingProps = LogicFuncProps<
  Record<string, never>,
  Aria2NatStatus
>;

/**
 * 刷新NAT端口映射
 */
export default async function refreshNatMapping(
  _props: RefreshNatMappingProps,
): Promise<Aria2NatStatus> {
  aria2Logger.info('[Aria2-Server] 刷新NAT端口映射');
  return Aria2Application.refreshNatMapping();
}
