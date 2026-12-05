import React, { useEffect } from 'react';
import { WhalePet } from './components/WhalePet';
import { PetDesktopStage, TransparentWindowStyle } from './styles';

/** 桌宠窗口页面（实体小窗宿主；宠物区域内可交互，空白区点击穿透） */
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
