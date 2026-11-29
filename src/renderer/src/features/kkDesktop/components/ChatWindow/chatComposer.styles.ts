/**
 * chatComposer.styles — 对话输入区外观（仅 --void-* 设计令牌，明暗主题自动适配）。
 */
import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';

/** 底部输入区 */
export const ComposerBar = styled.div`
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 12px 10px;
  border-top: 1px solid var(--void-border-soft);
`;

/** 输入框 */
export const ComposerInput = styled.textarea`
  width: 100%;
  min-height: 56px;
  max-height: 120px;
  box-sizing: border-box;
  resize: none;
  padding: 6px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--void-bg-0);
  color: var(--void-fg-0);
  font-family: inherit;
  font-size: ${FontSize.Small};
  line-height: 1.5;

  &:focus {
    outline: none;
    border-color: var(--void-ring);
  }

  &:disabled {
    opacity: 0.6;
  }
`;

/** 工具行（话筒/发图/发送） */
export const ComposerTools = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 工具行右侧占位 */
export const ToolsSpacer = styled.span`
  flex: 1 1 auto;
`;

/** 小工具按钮 */
export const ToolButton = styled.button<{ $active?: boolean }>`
  padding: 3px 9px;
  border: 1px solid
    ${({ $active }) =>
      $active ? 'color-mix(in srgb, var(--void-accent) 36%, transparent)' : 'var(--void-border-soft)'};
  border-radius: ${Radius.Small};
  background: ${({ $active }) => ($active ? 'var(--void-accent-soft)' : 'var(--surface-control-bg)')};
  color: ${({ $active }) => ($active ? 'var(--void-accent-cool)' : 'var(--void-fg-2)')};
  font-size: ${FontSize.XSmall};
  cursor: pointer;

  &:hover:not(:disabled) {
    background: ${({ $active }) =>
      $active ? 'var(--void-accent-soft)' : 'var(--surface-control-bg-hover)'};
    color: var(--void-fg-0);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
`;

/** 发送按钮 */
export const SendButton = styled.button`
  padding: 4px 14px;
  border: 1px solid color-mix(in srgb, var(--void-accent) 42%, transparent);
  border-radius: ${Radius.Small};
  background: var(--void-accent);
  color: var(--void-accent-contrast);
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  cursor: pointer;

  &:hover:not(:disabled) {
    filter: brightness(1.08);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
`;

/** 输入区行内提示（附件失败/转写中） */
export const InlineHint = styled.div`
  color: var(--void-fg-3);
  font-size: ${FontSize.XSmall};

  &[data-danger='true'] {
    color: var(--void-status-danger);
  }
`;

/** 隐藏文件选择器（不用内联样式，故以 display:none 包裹） */
export const HiddenFileInput = styled.input`
  display: none;
`;
