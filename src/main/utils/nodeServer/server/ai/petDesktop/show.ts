import { LogicFuncProps } from '../../../router';
import { showKKDesktopWin } from '../../../../routerWin/kkDesktop/win';
import type { PetDesktopStatus } from '../../../../routerWin/kkDesktop/types';

type PetDesktopShowProps = LogicFuncProps<PetDesktopStatus, undefined>;

/** 显示桌宠窗口（不存在则创建；全屏架构下窗口固定覆盖工作区） */
export default async (_requestData: PetDesktopShowProps) => {
  return showKKDesktopWin();
};
