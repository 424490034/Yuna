import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { GeoIpStatus } from '../../../../aria2/settings/types';

type GetGeoIpStatusProps = LogicFuncProps<
  Record<string, never>,
  GeoIpStatus
>;

/** 读取本地 GeoIP 状态 */
export default async function getGeoIpStatus(
  _props: GetGeoIpStatusProps,
): Promise<GeoIpStatus> {
  aria2Logger.info('[Aria2-Server] 读取 GeoIP 状态');
  return Aria2Application.getGeoIpStatus();
}
