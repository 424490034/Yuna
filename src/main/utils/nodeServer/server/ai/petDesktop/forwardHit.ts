import { LogicFuncProps } from '../../../router';
import { setKKDesktopWinMouseIgnore } from '../../../../routerWin/kkDesktop/win';
import type { PetDesktopStatus } from '../../../../routerWin/kkDesktop/types';

type PetDesktopForwardHitProps = LogicFuncProps<
  PetDesktopStatus,
  { forward: boolean }
>;

/** 设置桌宠窗口鼠标穿透（true=穿透桌面，false=宠物区域可交互） */
export default async (requestData: PetDesktopForwardHitProps) => {
  const {
    requestBody: { body },
  } = requestData;
  return setKKDesktopWinMouseIgnore(body.forward);
};
