import React, { Component, useEffect, type ReactNode } from 'react';
import styled from 'styled-components';
import { Color } from '../../styles/Color';
import { FontSize } from '../../styles/FontSize';
import { Radius } from '../../styles/Radius';
import { WhalePet } from './components/WhalePet';
import { PetDesktopStage, TransparentWindowStyle } from './styles';

/** 页面级兜底（整树渲染异常时保持不透明，避免透明窗露出桌面或其它窗口） */
const PageFallback = styled.div`
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 16px;
  box-sizing: border-box;
  background: ${Color.BackgroundPrimary};
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Small};
  text-align: center;
  -webkit-app-region: no-drag;
`;

/** 兜底重载按钮 */
const ReloadButton = styled.button`
  padding: 4px 12px;
  border: 1px solid ${Color.BorderPrimary};
  border-radius: ${Radius.Small};
  background: ${Color.BackgroundSecondary};
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Small};
  cursor: pointer;

  &:hover {
    background: ${Color.BackgroundPrimary};
  }
`;

/** 页面级错误边界属性 */
type PetPageBoundaryProps = {
  /** 正常内容 */
  children: ReactNode;
};

/** 页面级错误边界状态 */
type PetPageBoundaryState = {
  /** 是否已捕获异常 */
  failed: boolean;
};

/** 桌宠页面错误边界（防止渲染异常卸载整树后透明窗露出其它内容） */
class PetPageBoundary extends Component<PetPageBoundaryProps, PetPageBoundaryState> {
  state: PetPageBoundaryState = { failed: false };

  static getDerivedStateFromError(): PetPageBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[pet] 桌宠页面渲染失败', error, info);
  }

  render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <PageFallback>
        <span>桌宠加载失败，请重试</span>
        <ReloadButton type="button" onClick={() => window.location.reload()}>
          重新加载
        </ReloadButton>
      </PageFallback>
    );
  }
}

/** 桌宠窗口页面入参 */
export type KKDesktopPageProps = {
  /** 本窗口承载的实例 id（多窗口一窗一宠；缺省回退首个可见实例） */
  petId?: string;
};

/** 桌宠窗口页面（实体小窗宿主；每窗只承载一个实例，宠物区域内可交互，空白区点击穿透） */
export const KKDesktopPage: React.FC<KKDesktopPageProps> = ({ petId }) => {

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
      <PetPageBoundary>
        <WhalePet petId={petId} />
      </PetPageBoundary>
    </PetDesktopStage>
  );
};
