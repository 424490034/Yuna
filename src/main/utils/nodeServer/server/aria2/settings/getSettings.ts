import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { Aria2SettingsDomains } from '../../../../aria2/settings/types';

type GetSettingsDomainsProps = LogicFuncProps<
  Record<string, never>,
  Aria2SettingsDomains
>;

/** 读取 NAT/GeoIP 设置域快照 */
export default async function getSettingsDomains(
  _props: GetSettingsDomainsProps,
): Promise<Aria2SettingsDomains> {
  aria2Logger.info('[Aria2-Server] 读取设置域');
  return Aria2Application.getSettingsDomains();
}
