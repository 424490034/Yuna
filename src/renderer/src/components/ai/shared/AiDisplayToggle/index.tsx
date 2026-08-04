import { memo, useCallback, type JSX } from 'react';
import { ThunderboltOutlined, ToolOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import styled from 'styled-components';

// info AiDisplayToggle Props
export interface AiDisplayToggleProps {
  // info 是否展示思考过程
  showThinking: boolean;
  // info 是否展示工具调用
  showTools: boolean;
  // info 切换思考展示
  onToggleThinking: () => void;
  // info 切换工具展示
  onToggleTools: () => void;
  // info 竖排模式（非 shell 悬浮场景：圆形 icon 纵向排列，参考消息流图 ToggleButton 风格）
  vertical?: boolean;
}

// info 按钮组容器 — 支持横向 / 竖排布局
const ToggleGroup = styled.div<{ $vertical?: boolean }>`
  display: flex;
  flex-direction: ${({ $vertical }) => ($vertical ? 'column' : 'row')};
  align-items: center;
  gap: 4px;
  margin-right: 8px;
`;

// info toggle 按钮（竖排模式为圆形，参考消息流图切换按钮风格）
const ToggleBtn = styled.button<{ $active: boolean; $round?: boolean }>`
  width: ${({ $round }) => ($round ? '32px' : '28px')};
  height: ${({ $round }) => ($round ? '32px' : '28px')};
  border: ${({ $round }) => ($round ? '1px' : '0.5px')} solid
    var(--border-color);
  border-radius: ${({ $round }) => ($round ? '50%' : '8px')};
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 14px;
  transition:
    background-color 0.2s ease,
    color 0.2s ease,
    border-color 0.2s ease;

  ${({ $active }) =>
    $active
      ? `
    background-color: var(--primary-light);
    color: var(--primary);
    border-color: var(--primary-alpha);
  `
      : `
    background-color: transparent;
    color: var(--text-secondary);
    &:hover {
      background-color: var(--edge-white-alpha-10);
      color: var(--text-primary);
      border-color: var(--text-desc);
    }
  `}
`;

// info AI 展示控制 toggle 按钮组（思考 + 工具调用）
export const AiDisplayToggle = memo(function AiDisplayToggle(
  props: AiDisplayToggleProps,
): JSX.Element {
  const {
    showThinking,
    showTools,
    onToggleThinking,
    onToggleTools,
    vertical = false,
  } = props;

  // info 思考按钮点击
  const handleThinkingClick = useCallback(() => {
    onToggleThinking();
  }, [onToggleThinking]);

  // info 工具按钮点击
  const handleToolsClick = useCallback(() => {
    onToggleTools();
  }, [onToggleTools]);

  return (
    <ToggleGroup $vertical={vertical}>
      <Tooltip
        title={showThinking ? '隐藏思考过程' : '显示思考过程'}
        placement={vertical ? 'left' : 'bottom'}
      >
        <ToggleBtn
          $active={showThinking}
          $round={vertical}
          onClick={handleThinkingClick}
          type="button"
          aria-label={showThinking ? '隐藏思考过程' : '显示思考过程'}
          aria-pressed={showThinking}
        >
          <ThunderboltOutlined />
        </ToggleBtn>
      </Tooltip>
      <Tooltip
        title={showTools ? '隐藏工具调用' : '显示工具调用'}
        placement={vertical ? 'left' : 'bottom'}
      >
        <ToggleBtn
          $active={showTools}
          $round={vertical}
          onClick={handleToolsClick}
          type="button"
          aria-label={showTools ? '隐藏工具调用' : '显示工具调用'}
          aria-pressed={showTools}
        >
          <ToolOutlined />
        </ToggleBtn>
      </Tooltip>
    </ToggleGroup>
  );
});
