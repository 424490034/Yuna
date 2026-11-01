import { LogicFuncProps } from '../../../router';
import { openIdePetSettings } from '../../../../petDesktop/petOpenSettings';
import type { PetOpenSettingsResult } from '../../../../petDesktop/petOpenSettings';

type PetDesktopOpenSettingsProps = LogicFuncProps<
  PetOpenSettingsResult,
  undefined
>;

/** 桌宠右键「桌宠设置」跳转 ide 设置页桌宠区块 */
export default async (_requestData: PetDesktopOpenSettingsProps) => {
  return openIdePetSettings();
};
