import React, { memo, useCallback, useState } from 'react';
import styled from 'styled-components';
import { Icon, SnapScreen } from '../../../../components/General';
import { Color } from '../../../../styles/Color';
import { CHROME_CONFIG } from '../../consts/tab';
import { NotepadTab } from '../../types/document';
import { useWindowDrag } from './useWindowDrag';
import { TabBar } from '../DocumentTabs/TabBar';

/**
 * NotepadChrome 组件属性
 */
interface NotepadChromeProps {
  /** 应用 action */
  app?: string;

  /** 应用图标 */
  icon?: string;

  /** 窗口尺寸状态 */
  size?: string;

  /** 是否反色 */
  invert?: boolean;

  /** 标签页列表 */
  tabs: NotepadTab[];

  /** 切换标签页 */
  onSwitchTab: (tabId: string) => void;

  /** 关闭标签页 */
  onCloseTab: (tabId: string) => void;

  /** 创建新标签页 */
  onCreateTab: () => void;
}

/**
 * 工具栏容器
 */
const ChromeWrapper = styled.div`
  display: flex;
  align-items: center;
  height: ${CHROME_CONFIG.HEIGHT}px;
  padding: ${CHROME_CONFIG.PADDING};
  background-color: ${Color.EdgeChromeBackground};
  border-radius: 12px 12px 0 0;
  gap: 4px;
  flex-shrink: 0;
`;

/**
 * 应用图标拖拽区
 */
const AppDragArea = styled.div`
  display: flex;
  align-items: center;
  height: 100%;
  color: ${Color.White};
  cursor: move;
  flex-shrink: 0;
`;

/**
 * 标签页容器
 */
const TabArea = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
  height: 100%;
  gap: 4px;
`;

/**
 * 空白拖拽区
 */
const EmptyDragArea = styled.div`
  min-width: 20px;
  height: 100%;
  cursor: move;
  flex: 1;
`;

/**
 * 窗口控制按钮组
 */
const ControlsWrapper = styled.div`
  display: flex;
  align-items: center;
  height: 100%;
  flex-shrink: 0;
  color: ${Color.White};
`;

/**
 * 贴靠菜单容器
 */
const SnapWrapper = styled.div`
  height: 100%;
`;

/**
 * 缩放手柄区域
 */
const ResizeHandles = memo<{ onMouseDown: (e: React.MouseEvent<HTMLDivElement>) => void }>(
  ({ onMouseDown }) => (
    <>
      <div className="resizecont topone">
        <div className="flex">
          <div className="conrsz cursor-nw-resize" data-op="1" onMouseDown={onMouseDown} data-vec="-1,-1" />
          <div className="edgrsz cursor-n-resize wdws" data-op="1" onMouseDown={onMouseDown} data-vec="-1,0" />
        </div>
      </div>
      <div className="resizecont leftone">
        <div className="h-full">
          <div className="edgrsz cursor-w-resize hdws" data-op="1" onMouseDown={onMouseDown} data-vec="0,-1" />
        </div>
      </div>
      <div className="resizecont rightone">
        <div className="h-full">
          <div className="edgrsz cursor-w-resize hdws" data-op="1" onMouseDown={onMouseDown} data-vec="0,1" />
        </div>
      </div>
      <div className="resizecont bottomone">
        <div className="flex">
          <div className="conrsz cursor-ne-resize" data-op="1" onMouseDown={onMouseDown} data-vec="1,-1" />
          <div className="edgrsz cursor-n-resize wdws" data-op="1" onMouseDown={onMouseDown} data-vec="1,0" />
          <div className="conrsz cursor-nw-resize" data-op="1" onMouseDown={onMouseDown} data-vec="1,1" />
        </div>
      </div>
    </>
  ),
);

ResizeHandles.displayName = 'ResizeHandles';

/**
 * 记事本窗口工具栏
 * 集成应用图标、菜单栏、标签页、窗口控制按钮
 */
export const NotepadChrome = memo<NotepadChromeProps>(
  ({ app, icon, size, invert, tabs, onSwitchTab, onCloseTab, onCreateTab }) => {
    /** 拖拽逻辑 */
    const { handleDragStart, handleFront } = useWindowDrag(app);

    /** 贴靠菜单状态 */
    const [snap, setSnap] = useState(false);

    /** 打开贴靠菜单 */
    const openSnap = useCallback(() => setSnap(true), []);

    /** 关闭贴靠菜单 */
    const closeSnap = useCallback(() => setSnap(false), []);

    return (
      <>
        <ChromeWrapper className="toolbar">
          {/* 应用图标 + 拖拽 */}
          <AppDragArea onClick={handleFront} onMouseDown={handleDragStart} data-op="0">
            <Icon src={icon} width={14} />
          </AppDragArea>

          {/* 标签页区域 */}
          <TabArea>
            <TabBar
              tabs={tabs}
              onSwitchTab={onSwitchTab}
              onCloseTab={onCloseTab}
              onCreateTab={onCreateTab}
            />
          </TabArea>

          {/* 空白拖拽区 */}
          <EmptyDragArea onClick={handleFront} onMouseDown={handleDragStart} data-op="0" />

          {/* 窗口控制按钮 */}
          <ControlsWrapper className="actbtns">
            <Icon invert={invert} click={app} payload="mnmz" pr src="minimize" ui width={12} />
            <SnapWrapper className="snapbox" data-hv={snap} onMouseOver={openSnap} onMouseLeave={closeSnap}>
              <Icon
                invert={invert}
                click={app}
                ui
                pr
                width={12}
                payload="mxmz"
                src={size === 'full' ? 'maximize' : 'maxmin'}
              />
              <SnapScreen invert={invert} app={app} snap={snap} closeSnap={closeSnap} />
            </SnapWrapper>
            <Icon className="closeBtn" invert={invert} click={app} payload="close" pr src="close" ui width={14} />
          </ControlsWrapper>
        </ChromeWrapper>

        {/* 缩放手柄 */}
        <ResizeHandles onMouseDown={handleDragStart} />
      </>
    );
  },
);

NotepadChrome.displayName = 'NotepadChrome';
