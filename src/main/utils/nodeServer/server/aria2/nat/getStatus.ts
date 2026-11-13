import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { Aria2NatStatus } from '../../../../aria2/types/monitor';

type GetNatStatusProps = LogicFuncProps<
  Record<string, never>,
  Aria2NatStatus
>;

/**
 * 获取NAT端口映射状态
 */
export default async function getNatStatus(
  _props: GetNatStatusProps,
): Promise<Aria2NatStatus> {
  aria2Logger.info('[Aria2-Server] 获取NAT状态');
  return Aria2Application.getNatStatus();
}
