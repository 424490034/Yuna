import { LogicFuncProps } from '../../../router';
import { getKKDesktopStatus } from '../../../../routerWin/kkDesktop/win';
import type { PetDesktopStatus } from '../../../../routerWin/kkDesktop/types';

type PetDesktopStatusProps = LogicFuncProps<PetDesktopStatus, undefined>;

/** 查询桌宠窗口状态 */
export default async (_requestData: PetDesktopStatusProps) => {
  return getKKDesktopStatus();
};
