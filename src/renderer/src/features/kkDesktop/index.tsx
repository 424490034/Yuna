import React, { useEffect } from 'react';
import { WhalePet } from './components/WhalePet';
import { PetDesktopStage, TransparentWindowStyle } from './styles';

/** 桌宠窗口页面（全屏点击穿透宿主；窗口固定覆盖工作区，宠物区域内可交互） */
export const KKDesktopPage = () => {

  /** 透明窗口标记 */
  useEffect(() => {
    document.documentElement.dataset.kkTransparent = 'true';
    document.body.dataset.kkTransparent = 'true';
    return () => {
      delete document.documentElement.dataset.kkTransparent;
      delete document.body.dataset.kkTransparent;
    };
  }, []);

  return (
    <PetDesktopStage>
      <TransparentWindowStyle />
      <WhalePet />
    </PetDesktopStage>
  );
};
