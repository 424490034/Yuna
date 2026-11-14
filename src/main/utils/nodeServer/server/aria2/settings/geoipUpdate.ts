import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { GeoIpStatus } from '../../../../aria2/settings/types';

type UpdateGeoIpDatabaseProps = LogicFuncProps<
  Record<string, never>,
  GeoIpStatus
>;

/** 手动更新本地 GeoIP 数据库 */
export default async function updateGeoIpDatabase(
  _props: UpdateGeoIpDatabaseProps,
): Promise<GeoIpStatus> {
  aria2Logger.info('[Aria2-Server] 手动更新 GeoIP 数据库');
  return Aria2Application.updateGeoIpDatabase();
}
