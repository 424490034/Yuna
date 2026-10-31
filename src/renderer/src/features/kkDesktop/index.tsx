import React, { useEffect } from 'react';
import { WhalePet } from './components/WhalePet';
import { PetDesktopStage, TransparentWindowStyle } from './styles';
import { useForwardHit } from './hooks/useForwardHit';

/** 桌宠窗口页面（全屏点击穿透宿主；窗口固定覆盖工作区，宠物区域内可交互） */
export const KKDesktopPage = () => {
  /** 鼠标穿透控制（单实例：页面挂载即穿透，宠物区域命中时切换） */
  const { setForward } = useForwardHit();

  /** 透明窗口标记 */
  useEffect(() => {
    document.documentElement.dataset.kkTransparent = 'true';
    document.body.dataset.kkTransparent = 'true';
    return () => {
      delete document.documentElement.dataset.kkTransparent;
      delete document.body.dataset.kkTransparent;
    };
  }, []);

  /** 挂载即恢复全屏穿透（防止窗口创建后误拦截桌面点击） */
  useEffect(() => {
    setForward(true);
  }, [setForward]);

  return (
    <PetDesktopStage>
      <TransparentWindowStyle />
      <WhalePet forwardController={setForward} />
    </PetDesktopStage>
  );
};
