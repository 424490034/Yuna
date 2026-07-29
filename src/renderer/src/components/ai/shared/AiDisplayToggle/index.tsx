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
}

// info 暗色主题 toggle 按钮
const ToggleBtn = styled.button<{ $active: boolean }>`
  width: 28px;
  height: 28px;
  border: 0.5px solid var(--border-color);
  border-radius: 8px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 14px;
  transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;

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
  const { showThinking, showTools, onToggleThinking, onToggleTools } = props;

  // info 思考按钮点击
  const handleThinkingClick = useCallback(() => {
    onToggleThinking();
  }, [onToggleThinking]);

  // info 工具按钮点击
  const handleToolsClick = useCallback(() => {
    onToggleTools();
  }, [onToggleTools]);

  return (
    <>
      <Tooltip
        title={showThinking ? '隐藏思考过程' : '显示思考过程'}
        placement="bottom"
      >
        <ToggleBtn
          $active={showThinking}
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
        placement="bottom"
      >
        <ToggleBtn
          $active={showTools}
          onClick={handleToolsClick}
          type="button"
          aria-label={showTools ? '隐藏工具调用' : '显示工具调用'}
          aria-pressed={showTools}
        >
          <ToolOutlined />
        </ToggleBtn>
      </Tooltip>
    </>
  );
});