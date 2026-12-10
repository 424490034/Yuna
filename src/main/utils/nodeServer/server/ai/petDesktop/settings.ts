import { LogicFuncProps } from '../../../router';
import { getPetSettingsStore } from '../../../../petDesktop/petSettingsStore';
import { pushPetSettingsSnapshot } from '../../../../petDesktop/petIdeEventBridge';
import { reconcilePetWindows } from '../../../../routerWin/kkDesktop/win';
import type { PetSettings } from '../../../../petDesktop/petSettings';

type PetSettingsUpdateProps = LogicFuncProps<PetSettings, Partial<PetSettings>>;

/** 设置更新：合并落盘、推送快照到全部桌宠窗口，并按实例增删/展示面变化重建窗口 */
export default async (requestData: PetSettingsUpdateProps) => {
  const {
    requestBody: { body },
  } = requestData;
  const merged = getPetSettingsStore().updateSettings(body ?? {});
  pushPetSettingsSnapshot();
  // info 实例增删/展示面变更时补齐或关闭对应独立窗口
  reconcilePetWindows();
  return { settings: merged };
};
