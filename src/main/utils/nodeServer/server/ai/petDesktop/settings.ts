import { LogicFuncProps } from '../../../router';
import { getPetSettingsStore } from '../../../../petDesktop/petSettingsStore';
import { pushPetSettingsSnapshot } from '../../../../petDesktop/petIdeEventBridge';
import type { PetSettings } from '../../../../petDesktop/petSettings';

type PetSettingsUpdateProps = LogicFuncProps<PetSettings, Partial<PetSettings>>;

/** 更新桌宠设置（Partial 合并；写库后推送快照到桌宠窗口即时生效，返回最新全量设置） */
export default async (requestData: PetSettingsUpdateProps) => {
  const {
    requestBody: { body },
  } = requestData;
  const merged = getPetSettingsStore().updateSettings(body ?? {});
  pushPetSettingsSnapshot();
  return { settings: merged };
};
