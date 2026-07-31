import { memo, useCallback } from 'react';
import { SettingOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Icon } from '../../../components/General';
import { Color } from '../../../styles/Color';
import { TabBar } from '../../edge/components/BrowserTab/TabBar';
import type { BrowserTab } from '../../edge/types';
import { EdgeElectronPageKey } from '../types';

/** Edge Electron 标题栏属性 */
interface ElectronTitleBarProps {
  /** 当前是否最大化 */
  isMaximized: boolean;

  /** 标签页列表 */
  tabs: BrowserTab[];

  /** 切换标签页 */
  onSwitchTab: (tabId: string) => void;

  /** 关闭标签页 */
  onCloseTab: (tabId: string) => void;

  /** 创建标签页 */
  onCreateTab: () => void;

  /** 切换页面键 */
  onPageKeyChange: (pageKey: EdgeElectronPageKey) => void;

  /** 最大化状态变更 */
  onMaximizedChange: (maximized: boolean) => void;

  /** 工具栏右侧附加操作（插槽） */
  toolbarSlot?: React.ReactNode;
}

/** Edge Electron 标题栏 */
export const ElectronTitleBar = memo<ElectronTitleBarProps>(({
  isMaximized,
  tabs,
  onSwitchTab,
  onCloseTab,
  onCreateTab,
  onPageKeyChange,
  onMaximizedChange,
  toolbarSlot,
}) => {
  /** 打开设置页 */
  const handleOpenSettings = useCallback(() => {
    onPageKeyChange(EdgeElectronPageKey.Settings);
  }, [onPageKeyChange]);

  /** 最小化窗口 */
  const handleMinimize = useCallback(() => {
    void window.electron?.edge.minimizeCurrentWindow();
  }, []);

  /** 最大化或还原窗口 */
  const handleToggleMaximize = useCallback(() => {
    void window.electron?.edge.toggleMaximizeCurrentWindow().then(onMaximizedChange);
  }, [onMaximizedChange]);

  /** 关闭窗口 */
  const handleClose = useCallback(() => {
    void window.electron?.edge.closeCurrentWindow();
  }, []);

  return (
    <TitleBarWrapper>
      <TitleArea>
        <Icon src="edge" width={14} />
      </TitleArea>
      <TabArea>
        <TabBar
          tabs={tabs}
          onSwitchTab={onSwitchTab}
          onCloseTab={onCloseTab}
          onCreateTab={onCreateTab}
          compact
        />
      </TabArea>
      <DragSpace />
      {toolbarSlot && <ToolbarSlotArea>{toolbarSlot}</ToolbarSlotArea>}
      <ControlArea>
        <ControlButton onClick={handleOpenSettings} title="设置">
          <SettingsIcon />
        </ControlButton>
        <ControlButton onClick={handleMinimize} title="最小化">
          <Icon invert pr src="minimize" ui width={12} />
        </ControlButton>
        <ControlButton onClick={handleToggleMaximize} title={isMaximized ? '还原' : '最大化'}>
          <Icon invert pr src={isMaximized ? 'maximize' : 'maxmin'} ui width={12} />
        </ControlButton>
        <ControlButton $danger onClick={handleClose} title="关闭">
          <Icon invert pr src="close" ui width={14} />
        </ControlButton>
      </ControlArea>
    </TitleBarWrapper>
  );
});

ElectronTitleBar.displayName = 'ElectronTitleBar';

/** 标题栏容器 */
const TitleBarWrapper = styled.div`
  height: 40px;
  display: flex;
  align-items: center;
  background-color: ${Color.EdgeChromeBackground};
  color: ${Color.White};
  flex-shrink: 0;
  -webkit-app-region: drag;
`;

/** 标题区域 */
const TitleArea = styled.div`
  width: 32px;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
`;

/** 标签页区域 */
const TabArea = styled.div`
  height: 100%;
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: calc(100% - 320px);
  flex-shrink: 1;
  -webkit-app-region: no-drag;
`;

/** 拖拽留白区域 */
const DragSpace = styled.div`
  min-width: 32px;
  height: 100%;
  flex: 1;
`;

/** 工具栏插槽区域 */
const ToolbarSlotArea = styled.div`
  height: 100%;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
`;

/** 控制按钮区域 */
const ControlArea = styled.div`
  height: 100%;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
`;

/** 控制按钮 */
const ControlButton = styled.button<{ $danger?: boolean }>`
  width: 46px;
  height: 100%;
  border: none;
  padding: 0;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: ${Color.White};
  background: transparent;
  transition: background-color 0.2s ease;

  &:hover {
    background-color: ${(props) => (props.$danger ? 'rgba(255, 0, 0, 0.8)' : 'rgba(136, 136, 136, 0.2)')};
  }
`;

/** 设置图标 */
const SettingsIcon = styled(SettingOutlined)`
  color: currentColor;
  font-size: 12px;
`;
