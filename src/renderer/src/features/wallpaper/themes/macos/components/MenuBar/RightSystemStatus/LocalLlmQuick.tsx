import React, { useCallback, useRef, useState } from 'react';
import axios from 'axios';
import localLlmLogo from '../../../../../../../assets/local-llm/logo.png';
import { getServePort } from '../../../../../../../../setupAxios';

/** 打开或聚焦本地模型管理窗口 */
const openLocalLlmWindow = async (): Promise<void> => {
  const response = await axios.post(
    `http://127.0.0.1:${getServePort()}/api/yuna/window/open`,
    { action: 'openLocalLlm', yunaWinId: 'wallpaper' },
    { timeout: 15000 },
  );
  if (!response.data || response.data.ok !== true) {
    throw new Error('local_llm_window_open_failed');
  }
};

/** 菜单栏本地模型快捷启动按钮 */
export const LocalLlmQuick = () => {
  /* 请求进行中，防重复点击 */
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);

  /* 点击打开或聚焦本地模型窗口 */
  const handleClick = useCallback(async () => {
    if (pendingRef.current) {
      return;
    }
    pendingRef.current = true;
    setPending(true);
    try {
      await openLocalLlmWindow();
    } catch {
      /* 打开失败保持静默，用户可重试 */
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }, []);

  return (
    <div
      className="flex items-center px-2 h-full rounded transition-colors hover:bg-white/10 cursor-pointer"
      onClick={() => void handleClick()}
      title="本地模型"
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          void handleClick();
        }
      }}
    >
      <img
        src={localLlmLogo}
        alt="本地模型"
        width={16}
        height={16}
        draggable={false}
        style={{ opacity: pending ? 0.5 : 1 }}
      />
    </div>
  );
};
