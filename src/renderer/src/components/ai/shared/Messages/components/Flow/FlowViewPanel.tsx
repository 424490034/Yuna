// info FlowViewPanel — 消息流图浮层面板
// info 包裹 FlowGraph 组件，提供标题栏、关闭/全屏按钮和浮动切换按钮
// info 节点点击时通过 onNavigate 回调跳转到对应消息

import React, { useCallback, useState } from 'react';
import { CloseOutlined, FullscreenOutlined, FullscreenExitOutlined, ApartmentOutlined } from '@ant-design/icons';
import { FlowGraph } from './FlowGraph';
import type { FlowGraphProps } from './Flow.types';
import * as S from './FlowViewPanel.styles';

export interface FlowViewPanelProps {
  /** 消息列表 */
  messages: FlowGraphProps['messages'];
  /** 节点点击跳转回调 */
  onNavigate: (messageId: string) => void;
  /** 是否可见（受控） */
  visible?: boolean;
  /** 可见性变化回调 */
  onVisibleChange?: (visible: boolean) => void;
}

/** FlowViewPanel — 消息流图浮层面板 */
export const FlowViewPanel: React.FC<FlowViewPanelProps> = ({
  messages,
  onNavigate,
  visible: controlledVisible,
  onVisibleChange,
}) => {
  const [localVisible, setLocalVisible] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const visible = controlledVisible !== undefined ? controlledVisible : localVisible;

  const handleToggle = useCallback(() => {
    const next = !visible;
    if (controlledVisible === undefined) {
      setLocalVisible(next);
    }
    onVisibleChange?.(next);
  }, [visible, controlledVisible, onVisibleChange]);

  const handleClose = useCallback(() => {
    if (controlledVisible === undefined) {
      setLocalVisible(false);
    }
    onVisibleChange?.(false);
  }, [controlledVisible, onVisibleChange]);

  const handleNodeClick = useCallback(
    (_nodeId: string, messageId: string) => {
      onNavigate(messageId);
    },
    [onNavigate],
  );

  const handleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => !prev);
  }, []);

  return (
    <>
      {/* 浮动切换按钮 */}
      <S.ToggleButton $active={visible} onClick={handleToggle} title="消息流图">
        <ApartmentOutlined />
      </S.ToggleButton>

      {/* 流图面板 */}
      <S.PanelRoot $visible={visible} $fullscreen={isFullscreen}>
        <S.PanelHeader>
          <S.PanelTitle>消息流图</S.PanelTitle>
          <S.HeaderActions>
            <S.HeaderButton onClick={handleFullscreen} title={isFullscreen ? '退出全屏' : '全屏'}>
              {isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
            </S.HeaderButton>
            <S.HeaderButton onClick={handleClose} title="关闭">
              <CloseOutlined />
            </S.HeaderButton>
          </S.HeaderActions>
        </S.PanelHeader>
        <S.PanelBody>
          <FlowGraph
            messages={messages}
            onNodeClick={handleNodeClick}
            readonly={false}
          />
        </S.PanelBody>
      </S.PanelRoot>
    </>
  );
};