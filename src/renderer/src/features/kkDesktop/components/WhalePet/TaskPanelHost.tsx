/**
 * 任务面板宿主：懒加载 TaskPanel，并保证加载中/加载失败时仍有不透明外壳。
 *
 * 面板坐标缺失时回退到窗口左上角，避免依赖主进程铺放推送导致整块面板不渲染、
 * 透明大窗把桌面或其它窗口内容露出来；懒加载失败时由错误边界兜底提示。
 */
import React, { Component, Suspense, lazy, type ReactNode } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';

/** 面板尺寸（与主进程 PET_TASKS_PANEL 保持一致） */
const PANEL_WIDTH = 880;
const PANEL_HEIGHT = 560;

/** 详情列懒加载：详情含 markdown 渲染链路，仅在任务面板真正打开后才拉取 */
const TaskPanel = lazy(() =>
  import('./TaskPanel').then((mod) => ({ default: mod.TaskPanel })),
);

/** 兜底面板外壳（与 TaskPanel 面板同尺寸、同底色，避免露出后方窗口） */
const FallbackShell = styled.div<{ $x: number; $y: number }>`
  position: absolute;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  width: ${PANEL_WIDTH}px;
  height: ${PANEL_HEIGHT}px;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 14px 16px 16px;
  pointer-events: auto;
  border: 1px solid ${Color.BorderPrimary};
  border-radius: ${Radius.Large};
  background: ${Color.BackgroundPrimary};
  box-shadow: 0 18px 46px ${Color.CardHoverShadow};
  z-index: 100;
  -webkit-app-region: no-drag;
`;

/** 兜底面板头部 */
const FallbackHeader = styled.div`
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  margin-bottom: 10px;
  border-bottom: 1px solid ${Color.BorderPrimary};
`;

/** 兜底面板标题 */
const FallbackTitle = styled.span`
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
`;

/** 头部右侧占位 */
const HeaderSpacer = styled.span`
  flex: 1 1 auto;
`;

/** 关闭按钮 */
const CloseButton = styled.button`
  padding: 4px 10px;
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

/** 兜底面板正文 */
const FallbackBody = styled.div`
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

/** 错误边界属性 */
type PanelBoundaryProps = {
  /** 正常内容 */
  children: ReactNode;
  /** 异常时的兜底内容 */
  fallback: ReactNode;
};

/** 错误边界状态 */
type PanelBoundaryState = {
  /** 是否已捕获异常 */
  failed: boolean;
};

/** 任务面板错误边界（懒加载 chunk 失败或渲染异常时显示兜底面板） */
class PanelBoundary extends Component<PanelBoundaryProps, PanelBoundaryState> {
  state: PanelBoundaryState = { failed: false };

  static getDerivedStateFromError(): PanelBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[pet] 任务面板加载失败', error, info);
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** 任务面板宿主属性 */
export type TaskPanelHostProps = {
  /** 面板左上角窗口内坐标 */
  x: number;
  /** 面板左上角窗口内坐标 */
  y: number;
  /** 关闭面板 */
  onClose: () => void;
};

/** 任务面板宿主 */
export const TaskPanelHost: React.FC<TaskPanelHostProps> = ({ x, y, onClose }) => {
  /** 加载中兜底外壳 */
  const loadingShell = (
    <FallbackShell $x={x} $y={y} data-pet-hit>
      <FallbackHeader>
        <FallbackTitle>任务列表</FallbackTitle>
        <HeaderSpacer />
        <CloseButton type="button" onClick={onClose}>
          关闭
        </CloseButton>
      </FallbackHeader>
      <FallbackBody>任务列表加载中…</FallbackBody>
    </FallbackShell>
  );

  /** 加载失败兜底外壳 */
  const failedShell = (
    <FallbackShell $x={x} $y={y} data-pet-hit>
      <FallbackHeader>
        <FallbackTitle>任务列表</FallbackTitle>
        <HeaderSpacer />
        <CloseButton type="button" onClick={onClose}>
          关闭
        </CloseButton>
      </FallbackHeader>
      <FallbackBody>任务面板加载失败，请关闭后重试</FallbackBody>
    </FallbackShell>
  );

  return (
    <PanelBoundary fallback={failedShell}>
      <Suspense fallback={loadingShell}>
        <TaskPanel x={x} y={y} onClose={onClose} />
      </Suspense>
    </PanelBoundary>
  );
};
