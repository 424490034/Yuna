import React, { memo, useCallback, useState } from 'react';
import { SettingOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Icon, SnapScreen } from '../../../../components/General';
import { Color } from '../../../../styles/Color';

/**
 * 窗口控制组件属性
 */
interface WindowControlsProps {
  /** 应用 action */
  app?: string;

  /** 窗口尺寸状态 */
  size?: string;

  /** 是否反色 */
  invert?: boolean;

  /** 打开 Edge 设置 */
  onOpenSettings: () => void;
}

/**
 * 控制按钮容器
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
 * 设置按钮
 */
const SettingsButton = styled.button`
  width: 30px;
  height: 100%;
  border: none;
  padding: 0;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: inherit;
  background: transparent;
  cursor: pointer;
  transition: all ease-in-out 60ms;

  &:hover {
    background: rgba(136, 136, 136, 0.2);
  }
`;

/**
 * 设置图标
 */
const SettingsIcon = styled(SettingOutlined)`
  color: currentColor;
  font-size: 12px;
`;

/**
 * 窗口控制组件
 */
export const WindowControls = memo<WindowControlsProps>(({ app, size, invert, onOpenSettings }) => {
  /** 贴靠菜单显示状态 */
  const [snap, setSnap] = useState(false);

  /** 打开贴靠菜单 */
  const openSnap = useCallback(() => {
    setSnap(true);
  }, []);

  /** 关闭贴靠菜单 */
  const closeSnap = useCallback(() => {
    setSnap(false);
  }, []);

  return (
    <ControlsWrapper className="actbtns">
      <SettingsButton onClick={onOpenSettings} title="浏览器设置" type="button">
        <SettingsIcon />
      </SettingsButton>
      <Icon
        invert={invert}
        click={app}
        payload="mnmz"
        pr
        src="minimize"
        ui
        width={12}
      />
      <SnapWrapper
        className="snapbox"
        data-hv={snap}
        onMouseOver={openSnap}
        onMouseLeave={closeSnap}
      >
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
      <Icon
        className="closeBtn"
        invert={invert}
        click={app}
        payload="close"
        pr
        src="close"
        ui
        width={14}
      />
    </ControlsWrapper>
  );
});

WindowControls.displayName = 'WindowControls';
