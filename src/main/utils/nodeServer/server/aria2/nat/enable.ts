import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { Aria2SettingsDomains } from '../../../../aria2/settings/types';

type EnableNatProps = LogicFuncProps<
  Record<string, never>,
  Aria2SettingsDomains
>;

/** 启用 NAT 端口映射 */
export default async function enableNat(
  _props: EnableNatProps,
): Promise<Aria2SettingsDomains> {
  aria2Logger.info('[Aria2-Server] 启用 NAT 端口映射');
  return Aria2Application.setNatEnabled(true);
}
