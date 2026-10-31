import { LogicFuncProps } from '../../../router';
import { getKKDesktopStatus } from '../../../../routerWin/kkDesktop/win';
import type { PetDesktopStatus } from '../../../../routerWin/kkDesktop/types';

type PetDesktopBoundsSetProps = LogicFuncProps<PetDesktopStatus, { bounds?: unknown }>;

/** 设置桌宠窗口边界（全屏穿透架构下窗口位置固定，此接口保留兼容旧调用，直接返回状态快照） */
export default async (_requestData: PetDesktopBoundsSetProps) => {
  return getKKDesktopStatus();
};
