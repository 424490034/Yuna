import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { getExternalAddress } from '../../../../aria2/utils/stun';
import type { Aria2ExternalAddressResult } from '../../../../aria2/types/monitor';

type GetNatExternalAddressProps = LogicFuncProps<
  Record<string, never>,
  Aria2ExternalAddressResult
>;

/**
 * 通过 STUN 检测外网 IP 与端口
 * @returns 外网地址探测结果
 */
export default async function getNatExternalAddress(
  _props: GetNatExternalAddressProps,
): Promise<Aria2ExternalAddressResult> {
  aria2Logger.info('[Aria2-Server] 检测 NAT 外网地址');
  try {
    const settings = Aria2Application.getNatSettings();
    const servers =
      settings.stunServers.length > 0 ? settings.stunServers : undefined;
    const result = await getExternalAddress(servers);
    return { ...result, error: '' };
  } catch (error) {
    return {
      ip: '',
      port: 0,
      server: '',
      elapsedMs: 0,
      error: (error as Error).message,
    };
  }
}
