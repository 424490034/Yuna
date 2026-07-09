/**
 * TitleBar 组件
 * 仿 Windows 11 的窗口控制栏
 * 使用 Redux dispatch 来控制应用内的窗口状态
 * 使用 styled-components 和 antd Design Token
 */
import { useCallback } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { AllReducers } from '../../../../reducers';
import { useWelcomeGuideContext } from '../../providers/WelcomeGuideContext';
import {
  TitleBarWrapper,
  DragRegion,
  TitleText,
  WindowControlsContainer,
  WindowButton,
} from './TitleBarStyles';

/* 帮助图标 */
function HelpIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <circle
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
      />
      <path
        d="M9 9c0-1.657 1.343-3 3-3s3 1.343 3 3c0 1.5-1.5 2-3 3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="12" cy="17" r="1" fill="currentColor" />
    </svg>
  );
}

/* 最小化图标 */
function MinimizeIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="1" y="5.5" width="10" height="1" fill="currentColor" />
    </svg>
  );
}

/* 最大化图标 */
function MaximizeIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect
        x="1"
        y="1"
        width="10"
        height="10"
        stroke="currentColor"
        strokeWidth="1"
        fill="none"
      />
    </svg>
  );
}

/* 还原图标 */
function RestoreIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect
        x="2"
        y="4"
        width="6"
        height="6"
        stroke="currentColor"
        strokeWidth="1"
        fill="none"
      />
      <path
        d="M4 4V2h6v6h-2"
        stroke="currentColor"
        strokeWidth="1"
        fill="none"
      />
    </svg>
  );
}

/* 关闭图标 */
function CloseIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M1 1L13 13M1 13L13 1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* 主标题栏组件 */
export function TitleBar() {
  const wnapp = useSelector((state: AllReducers) => state.apps.openclaw);
  const dispatch = useDispatch();
  const { openGuide } = useWelcomeGuideContext();
  const appAction = wnapp?.action;
  const appSize = wnapp?.size;

  /* 最小化窗口 */
  const handleMinimize = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (!appAction) return;
      dispatch({
        type: appAction,
        payload: 'mnmz',
      });
    },
    [dispatch, appAction],
  );

  /* 最大化/还原窗口 */
  const handleMaximize = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (!appAction) return;
      dispatch({
        type: appAction,
        payload: 'mxmz',
      });
    },
    [dispatch, appAction],
  );

  /* 关闭窗口 */
  const handleClose = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (!appAction) return;
      dispatch({
        type: appAction,
        payload: 'close',
      });
    },
    [dispatch, appAction],
  );

  /* 打开引导页 */
  const handleOpenGuide = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      openGuide();
    },
    [openGuide],
  );

  /* 阻止窗口控制区事件冒泡到外层窗口激活逻辑 */
  const handleWindowControlsMouseDown = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.stopPropagation();
    },
    [],
  );

  /* 阻止窗口控制区点击冒泡到外层窗口激活逻辑 */
  const handleWindowControlsClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.stopPropagation();
    },
    [],
  );

  /* 拖动相关变量 */
  let posM = [0, 0];
  let posP = [0, 0];
  let wnappEl: HTMLElement | null = null;

  /* 拖动开始 */
  const handleDragStart = (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
    /* 最大化状态不允许拖动 */
    if (appSize === 'full') {
      return;
    }

    e.preventDefault();
    posM = [e.clientY, e.clientX];
    wnappEl = e.currentTarget.closest('.floatTab') as HTMLElement;

    if (wnappEl) {
      wnappEl.classList.add('notrans');
      posP = [wnappEl.offsetTop, wnappEl.offsetLeft];
    }

    document.onmouseup = handleDragEnd;
    document.onmousemove = handleDragMove;
  };

  /* 拖动移动 */
  const handleDragMove = (e: MouseEvent) => {
    e.preventDefault();
    if (!wnappEl) return;

    const pos0 = posP[0] + e.clientY - posM[0];
    const pos1 = posP[1] + e.clientX - posM[1];
    wnappEl.style.top = `${pos0}px`;
    wnappEl.style.left = `${pos1}px`;
  };

  /* 拖动结束 */
  const handleDragEnd = () => {
    document.onmouseup = null;
    document.onmousemove = null;

    if (!wnappEl || !appAction) return;

    wnappEl.classList.remove('notrans');

    dispatch({
      type: appAction,
      payload: 'resize',
      dim: {
        width: window.getComputedStyle(wnappEl).width,
        height: window.getComputedStyle(wnappEl).height,
        top: window.getComputedStyle(wnappEl).top,
        left: window.getComputedStyle(wnappEl).left,
      },
    });
  };

  if (!wnapp) {
    return null;
  }

  return (
    <TitleBarWrapper>
      {/* 左侧：拖拽区域 */}
      <DragRegion onMouseDown={handleDragStart} $maximized={appSize === 'full'}>
        <TitleText>OpenClaw</TitleText>
      </DragRegion>

      {/* 右侧：窗口控制按钮 */}
      <WindowControlsContainer
        onMouseDown={handleWindowControlsMouseDown}
        onClick={handleWindowControlsClick}
      >
        {/* 帮助按钮 */}
        <WindowButton onClick={handleOpenGuide} title="帮助">
          <HelpIcon />
        </WindowButton>

        {/* 最小化按钮 */}
        <WindowButton onClick={handleMinimize} title="最小化">
          <MinimizeIcon />
        </WindowButton>

        {/* 最大化/还原按钮 */}
        <WindowButton
          onClick={handleMaximize}
          title={appSize === 'full' ? '还原' : '最大化'}
        >
          {appSize === 'full' ? <RestoreIcon /> : <MaximizeIcon />}
        </WindowButton>

        {/* 关闭按钮 */}
        <WindowButton onClick={handleClose} $variant="close" title="关闭">
          <CloseIcon />
        </WindowButton>
      </WindowControlsContainer>
    </TitleBarWrapper>
  );
}
