import { LogicFuncProps } from '../../../router';
import { openKKDesktopWin } from '../../../../routerWin/kkDesktop/win';
import type { PetDesktopStatus } from '../../../../routerWin/kkDesktop/types';

type PetDesktopOpenProps = LogicFuncProps<PetDesktopStatus, undefined>;

/** 打开桌宠窗口（不存在则创建；全屏架构下窗口固定覆盖工作区） */
export default async (_requestData: PetDesktopOpenProps) => {
  return openKKDesktopWin();
};
