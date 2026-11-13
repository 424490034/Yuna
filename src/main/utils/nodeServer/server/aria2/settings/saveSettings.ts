import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { Aria2SettingsDomains } from '../../../../aria2/settings/types';
import type { Aria2SettingsPatch } from '../../../../aria2/settings';

/** 保存设置域请求 */
export interface SaveSettingsDomainsRequest {
  /** 设置补丁 */
  patch: Aria2SettingsPatch;
}

type SaveSettingsDomainsProps = LogicFuncProps<
  SaveSettingsDomainsRequest,
  Aria2SettingsDomains
>;

/** 保存 NAT/GeoIP 设置域补丁 */
export default async function saveSettingsDomains({
  requestBody,
}: SaveSettingsDomainsProps): Promise<Aria2SettingsDomains> {
  aria2Logger.info('[Aria2-Server] 保存设置域');
  return Aria2Application.saveSettingsDomains(requestBody.body.patch ?? {});
}
