import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { Aria2SettingsDomains } from '../../../../aria2/settings/types';

type DisableNatProps = LogicFuncProps<
  Record<string, never>,
  Aria2SettingsDomains
>;

/** 禁用 NAT 端口映射 */
export default async function disableNat(
  _props: DisableNatProps,
): Promise<Aria2SettingsDomains> {
  aria2Logger.info('[Aria2-Server] 禁用 NAT 端口映射');
  return Aria2Application.setNatEnabled(false);
}
