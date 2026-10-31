import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  PetDesktopBounds,
  PetDesktopStatus,
} from '../../../../main/utils/routerWin/kkDesktop/types';
import type { PetSettings } from '../../../../main/utils/petDesktop/petSettings';

/** 桌宠窗口状态查询 */
export const usePetDesktopStatus = (manual = true) =>
  useRequest<PetDesktopStatus>(
    { url: NodeIPCServerUrl.PetDesktopStatus, method: 'post' },
    { manual },
  );

/** 打开桌宠窗口（不存在则创建） */
export const usePetDesktopOpen = () =>
  useRequest<PetDesktopStatus, { bounds?: PetDesktopBounds | null }>({
    url: NodeIPCServerUrl.PetDesktopOpen,
    method: 'post',
  });

/** 显示桌宠窗口（不存在则创建并前置） */
export const usePetDesktopShow = () =>
  useRequest<PetDesktopStatus, { bounds?: PetDesktopBounds | null }>({
    url: NodeIPCServerUrl.PetDesktopShow,
    method: 'post',
  });

/** 隐藏桌宠窗口 */
export const usePetDesktopHide = () =>
  useRequest<PetDesktopStatus>({
    url: NodeIPCServerUrl.PetDesktopHide,
    method: 'post',
  });

/** 设置桌宠窗口边界（全屏架构下窗口固定，接口保留兼容） */
export const usePetDesktopBoundsSet = () =>
  useRequest<PetDesktopStatus, { bounds: PetDesktopBounds }>({
    url: NodeIPCServerUrl.PetDesktopBoundsSet,
    method: 'post',
  });

/** 设置桌宠窗口鼠标穿透（true=穿透桌面，false=宠物区域可交互） */
export const usePetDesktopForwardHit = () =>
  useRequest<PetDesktopStatus, { forward: boolean }>({
    url: NodeIPCServerUrl.PetDesktopForwardHit,
    method: 'post',
  });

/** 更新桌宠设置（Partial 合并；返回最新全量设置） */
export const usePetSettingsUpdate = () =>
  useRequest<{ settings: PetSettings }, Partial<PetSettings>>({
    url: NodeIPCServerUrl.PetSettingsUpdate,
    method: 'post',
  });

/** 桌宠跳转 ide 会话结果 */
export interface PetFocusThreadResult {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

/** 桌宠点击气泡跳转 ide 会话（聚焦 ide 宿主窗口并广播目标线程） */
export const usePetDesktopFocusThread = () =>
  useRequest<PetFocusThreadResult, { threadId: string }>({
    url: NodeIPCServerUrl.PetDesktopFocusThread,
    method: 'post',
  });

export type { PetDesktopBounds, PetDesktopStatus, PetSettings };
