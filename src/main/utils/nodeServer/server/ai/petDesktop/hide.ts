import { LogicFuncProps } from '../../../router';
import { hideKKDesktopWin } from '../../../../routerWin/kkDesktop/win';
import type { PetDesktopStatus } from '../../../../routerWin/kkDesktop/types';

type PetDesktopHideProps = LogicFuncProps<PetDesktopStatus, undefined>;

/** 隐藏桌宠窗口 */
export default async (_requestData: PetDesktopHideProps) => {
  return hideKKDesktopWin();
};
