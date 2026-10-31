import { LogicFuncProps } from '../../../router';
import { getPetSettingsStore } from '../../../../petDesktop/petSettingsStore';
import type { PetSettings } from '../../../../petDesktop/petSettings';

type PetSettingsUpdateProps = LogicFuncProps<PetSettings, Partial<PetSettings>>;

/** 更新桌宠设置（Partial 合并；返回最新全量设置） */
export default async (requestData: PetSettingsUpdateProps) => {
  const {
    requestBody: { body },
  } = requestData;
  const merged = getPetSettingsStore().updateSettings(body ?? {});
  return { settings: merged };
};
