import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  usePetDesktopHide,
  usePetDesktopOpen,
  usePetDesktopShow,
  usePetDesktopStatus,
  type PetDesktopStatus,
} from '../../../../../../../../../apis/ai/petDesktop';

/** 桌宠开关磁贴模型 */
export type PetControlTileModel = {
  /** 窗口是否已打开 */
  enabled: boolean;
  /** 操作进行中 */
  loading: boolean;
  /** 开关操作 */
  onToggle: () => Promise<void>;
  /** 前台显示操作 */
  onShow: () => Promise<void>;
};

/** 桌宠开关磁贴控制（无后端依赖门禁） */
export const usePetControlTile = (isOpen: boolean): PetControlTileModel => {
  /** 窗口状态 */
  const [status, setStatus] = useState<PetDesktopStatus | null>(null);
  /** 状态查询 */
  const [, queryStatus] = usePetDesktopStatus(true);
  /** 打开窗口 */
  const [{ loading: openLoading }, openPet] = usePetDesktopOpen();
  /** 隐藏窗口 */
  const [{ loading: hideLoading }, hidePet] = usePetDesktopHide();
  /** 前台显示 */
  const [{ loading: showLoading }, showPet] = usePetDesktopShow();

  /** 弹层打开时刷新窗口状态 */
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const fetchStatus = async () => {
      try {
        const response = await queryStatus();
        setStatus(response?.data ?? null);
      } catch {
        setStatus(null);
      }
    };
    void fetchStatus();
  }, [isOpen, queryStatus]);

  /** 窗口是否已打开 */
  const enabled = useMemo(() => Boolean(status?.exists), [status]);

  /** 开关操作：已开则隐藏，未开则打开 */
  const onToggle = useCallback(async () => {
    try {
      if (enabled) {
        const response = await hidePet();
        setStatus(response?.data ?? null);
      } else {
        const response = await openPet();
        setStatus(response?.data ?? null);
      }
    } catch {
      setStatus(null);
    }
  }, [enabled, hidePet, openPet]);

  /** 前台显示操作 */
  const onShow = useCallback(async () => {
    try {
      const response = await showPet();
      setStatus(response?.data ?? null);
    } catch {
      setStatus(null);
    }
  }, [showPet]);

  return {
    enabled,
    loading: openLoading || hideLoading || showLoading,
    onToggle,
    onShow,
  };
};
