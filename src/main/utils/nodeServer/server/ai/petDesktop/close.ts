import { LogicFuncProps } from '../../../router';
import { closeKKDesktopWin, getKKDesktopStatus } from '../../../../routerWin/kkDesktop/win';
import type { PetDesktopStatus } from '../../../../routerWin/kkDesktop/types';

type PetDesktopCloseProps = LogicFuncProps<PetDesktopStatus, undefined>;

/** 关闭桌宠窗口（彻底销毁，与 hide 的可唤出语义区分） */
export default async (_requestData: PetDesktopCloseProps) => {
  closeKKDesktopWin();
  return getKKDesktopStatus();
};
