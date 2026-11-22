import React, { useCallback, useEffect, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import styled, { css } from 'styled-components';
import type { CSSProperties } from 'styled-components';
import { AllReducers } from '../../reducers';
import MoveSize from '../../components/MoveSize';
import { TotpVerifyGate } from '../../components/TotpVerify/TotpVerifyGate';
import { WindowWrapperConfigProvider } from '../../providers/windowWrapperConfig';
import { DownloaderGlobalStyle } from './styles/tokens';
import { AddTaskDialog } from './components/AddTaskDialog';
import { DownloadCenterNavProvider } from './providers/useDownloadCenterNav';
import type { AddTaskWindowInit } from './providers/useDownloadCenterNav';
import {
  ADD_TASK_WINDOW_MAX_HEIGHT,
  ADD_TASK_WINDOW_MAX_WIDTH,
  ADD_TASK_WINDOW_MIN_HEIGHT,
  ADD_TASK_WINDOW_MIN_WIDTH,
} from './addTaskWindowModel';
import type { AddTaskWindowParams } from './components/AddTaskDialog/types';

/**
 * 新建任务独立窗口
 * 与下载中心窗口共享外观令牌，关闭时仅隐藏自身窗口
 */
export const AddTaskWindow: React.FC = () => {
  // 当前窗口状态
  const wnapp = useSelector((state: AllReducers) => state.apps.downloadAddTask);
  // redux 派发器
  const dispatch = useDispatch();
  // 窗口容器标识
  const containerId = `${wnapp.icon}App`;
  // 打开参数
  const params = wnapp.params as unknown as AddTaskWindowParams | undefined;
  // 关闭当前窗口
  const closeWindow = useCallback(() => {
    dispatch({ type: wnapp.action, payload: 'close' });
  }, [dispatch, wnapp.action]);
  // 显示后在下一帧置顶，避免触发按钮的事件冒泡把下载中心重新抬到前面
  useEffect(() => {
    if (wnapp.hide) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      dispatch({ type: wnapp.action, payload: 'front' });
    });
    return () => cancelAnimationFrame(frame);
  }, [dispatch, params?.requestId, wnapp.action, wnapp.hide]);

  // 导航上下文初始化参数
  const init = useMemo<AddTaskWindowInit>(
    () => ({
      tab: params?.tab,
      prefill: params?.prefill ?? null,
      pendingUrl: params?.pendingUrl ?? null,
      pendingTorrents: params?.pendingTorrents ?? [],
      onClose: closeWindow,
    }),
    [closeWindow, params],
  );

  return (
    <Wrapper
      className="msfiles floatTab dpShad relative download-center-root"
      data-size={wnapp.size}
      data-max={wnapp.max}
      data-hide={wnapp.hide}
      id={containerId}
      $dim={wnapp.size === 'cstm' ? (wnapp.dim ?? null) : null}
      $full={wnapp.size === 'full'}
      $z={wnapp.z}
    >
      {!wnapp.hide && (
        <>
          <MoveSize app={wnapp.action as string} />
          <TotpVerifyGate>
            <WindowWrapperConfigProvider id={containerId}>
              <DownloaderGlobalStyle />
              <DownloadCenterNavProvider
                key={params?.requestId ?? 0}
                addTaskWindow={init}
              >
                <AddTaskDialog variant="window" />
              </DownloadCenterNavProvider>
            </WindowWrapperConfigProvider>
          </TotpVerifyGate>
        </>
      )}
    </Wrapper>
  );
};

/** 窗口根元素属性 */
interface WrapperProps {
  /** 自定义窗口尺寸 */
  $dim: CSSProperties | null;
  /** 是否全屏 */
  $full: boolean;
  /** 窗口层级 */
  $z: number;
}

/** 将尺寸值转换为 CSS 长度 */
const toCssLength = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined) {
    return '';
  }
  return typeof value === 'number' ? `${value}px` : value;
};

/** 窗口根元素 */
const Wrapper = styled.div<WrapperProps>`
  display: flex;
  flex-direction: column;
  min-width: ${ADD_TASK_WINDOW_MIN_WIDTH};
  min-height: ${ADD_TASK_WINDOW_MIN_HEIGHT};
  max-width: ${ADD_TASK_WINDOW_MAX_WIDTH};
  max-height: ${ADD_TASK_WINDOW_MAX_HEIGHT};
  background: var(--dl-background);
  color: var(--dl-foreground);
  overflow: hidden;
  border-radius: ${(props) => (props.$full ? 0 : 12)}px;
  z-index: ${(props) => props.$z};

  ${(props) =>
    props.$dim
      ? css`
          width: ${toCssLength(props.$dim.width)};
          height: ${toCssLength(props.$dim.height)};
          top: ${toCssLength(props.$dim.top)};
          left: ${toCssLength(props.$dim.left)};
        `
      : null}
`;
