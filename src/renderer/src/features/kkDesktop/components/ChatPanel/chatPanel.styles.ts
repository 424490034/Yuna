/**
 * 对话面板样式：结构与尺寸按对话面板规格实现，颜色走本项目 --void-* 令牌。
 */
import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';

/** 面板尺寸（与主进程 PET_CHAT_PANEL 一致） */
export const CHAT_PANEL_WIDTH = 720;
export const CHAT_PANEL_HEIGHT = 600;

/** 面板根（flex 纵向，间距/内边距按面板规格） */
export const PanelShell = styled.div<{ $x: number; $y: number }>`
  position: absolute;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  width: ${CHAT_PANEL_WIDTH}px;
  height: ${CHAT_PANEL_HEIGHT}px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  gap: 10px;
  padding: 12px 12px 10px;
  box-sizing: border-box;
  overflow: hidden;
  pointer-events: auto;
  color: var(--void-fg-0);
  font-size: ${FontSize.Medium};
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-lg);
  background: color-mix(in srgb, var(--void-bg-1) 96%, transparent);
  box-shadow: var(--shadow-floating);
  backdrop-filter: blur(18px) saturate(140%);
  z-index: 100;
  -webkit-app-region: no-drag;
`;

/** 宠物标签条 */
export const TabsRow = styled.div`
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

/** 宠物标签 */
export const Tab = styled.button<{ $active: boolean }>`
  border: 1px solid var(--void-border-soft);
  background: transparent;
  color: var(--void-fg-1);
  border-radius: var(--void-radius-md);
  padding: 3px 12px;
  font-size: ${FontSize.Small};
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;

  &:hover {
    background: var(--void-bg-2);
  }

  ${({ $active }) =>
    $active
      ? `
        background: var(--void-accent-soft);
        border-color: var(--void-border);
        color: var(--void-fg-0);
        font-weight: 500;
      `
      : ''}
`;

/** 工具栏（靠右） */
export const Tools = styled.div`
  flex: 0 0 auto;
  display: flex;
  justify-content: flex-end;
  gap: 6px;
`;

/** 小工具按钮 */
export const ToolButton = styled.button<{ $pressed?: boolean }>`
  border: 1px solid var(--void-border-soft);
  background: transparent;
  color: var(--void-fg-1);
  border-radius: var(--void-radius-sm);
  padding: 2px 10px;
  font-size: ${FontSize.Small};
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--void-bg-2);
  }

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }

  ${({ $pressed }) =>
    $pressed
      ? `
        background: var(--void-accent-soft);
        border-color: var(--void-border);
        color: var(--void-fg-0);
      `
      : ''}
`;

/** 人设卷帘（0fr → 1fr） */
export const PersonaRoll = styled.div<{ $open: boolean }>`
  flex: 0 0 auto;
  display: grid;
  grid-template-rows: ${({ $open }) => ($open ? '1fr' : '0fr')};
  transition: grid-template-rows 0.15s ease;
`;

/** 人设卷帘裁剪层 */
export const PersonaClip = styled.div`
  min-height: 0;
  overflow: hidden;
`;

/** 人设正文 */
export const PersonaBody = styled.div`
  max-height: 200px;
  overflow-y: auto;
  padding: 8px 12px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-md);
  background: var(--void-bg-1);
  color: var(--void-fg-0);
  font-size: ${FontSize.Medium};
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
`;

/** 残留历史提示条 */
export const OrphanBar = styled.div`
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: var(--void-radius-md);
  background: var(--void-accent-soft);
  color: var(--void-fg-1);
  font-size: ${FontSize.Small};
`;

/** 确认条 */
export const ConfirmBar = styled.div`
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: var(--void-radius-md);
  background: var(--void-status-error-soft);
  color: var(--void-fg-0);
  font-size: ${FontSize.Small};
`;

/** 危险按钮 */
export const DangerButton = styled.button`
  flex: 0 0 auto;
  border: none;
  border-radius: var(--void-radius-sm);
  background: var(--void-status-danger);
  color: var(--void-on-accent);
  padding: 2px 12px;
  font-size: ${FontSize.Small};
  cursor: pointer;

  &:hover {
    filter: brightness(1.08);
  }
`;

/** 列表区 */
export const ListArea = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding-right: 2px;
`;

/** 加载更早容器 */
export const OlderRow = styled.div`
  display: flex;
  justify-content: center;
  flex: 0 0 auto;
`;

/** 加载更早按钮 */
export const OlderButton = styled.button`
  border: none;
  border-radius: 999px;
  background: var(--void-bg-2);
  color: var(--void-fg-1);
  padding: 4px 12px;
  font-size: ${FontSize.Small};
  cursor: pointer;

  &:hover {
    background: var(--void-bg-3);
  }
`;

/** 到底提示 */
export const OlderNote = styled.span`
  color: var(--void-fg-2);
  font-size: ${FontSize.Small};
  padding: 4px 0;
`;

/** 记忆分界线 */
export const MemoryLine = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  color: var(--void-fg-3);
  font-size: ${FontSize.XSmall};

  &::before,
  &::after {
    content: '';
    flex: 1 1 auto;
    border-top: 1px dashed var(--void-border);
  }
`;

/** 记忆分界文案 */
export const MemoryNote = styled.span`
  flex: 0 0 auto;
`;

/** 单轮容器 */
export const Round = styled.div<{ $selecting: boolean; $selected: boolean }>`
  display: flex;
  align-items: flex-start;
  gap: 8px;

  ${({ $selecting }) =>
    $selecting
      ? `
        padding: 6px 10px;
        border-radius: var(--void-radius-md);
        cursor: pointer;
        transition: background 0.15s ease;
        &:hover { background: var(--void-bg-2); }
      `
      : ''}

  ${({ $selected }) => ($selected ? 'background: var(--void-accent-soft);' : '')}
`;

/** 勾选列 */
export const Pick = styled.label`
  flex: 0 0 auto;
  padding-top: 6px;
  opacity: 0.55;
  cursor: pointer;

  &:hover {
    opacity: 1;
  }
`;

/** 轮正文列 */
export const RoundBody = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 一条消息 */
export const Msg = styled.div<{ $mine: boolean }>`
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: 8px;
  max-width: 92%;

  ${({ $mine }) =>
    $mine
      ? 'align-self: flex-end; flex-direction: row-reverse;'
      : 'align-self: flex-start;'}
`;

/** 头像 */
export const Avatar = styled.img`
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  object-fit: cover;
`;

/** 宠物头像带边框 */
export const PetAvatar = styled(Avatar)`
  border: 1px solid var(--void-border-soft);
`;

/** 用户头像 SVG */
export const AvatarSvg = styled.svg`
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border-radius: 50%;
`;

/** 气泡 */
export const Bubble = styled.div<{ $mine: boolean }>`
  padding: 8px 12px;
  border-radius: var(--void-radius-md);
  word-break: break-word;
  line-height: 1.6;
  color: var(--void-fg-0);
  background: ${({ $mine }) => ($mine ? 'var(--void-accent-soft)' : 'var(--void-bg-2)')};
`;

/** 气泡正文 */
export const BubbleText = styled.div`
  white-space: pre-wrap;
`;

/** 气泡内图片按钮 */
export const ImgButton = styled.button`
  display: block;
  margin-top: 6px;
  padding: 0;
  border: none;
  background: none;
  cursor: zoom-in;
`;

/** 气泡内图片 */
export const BubbleImg = styled.img`
  display: block;
  max-width: 220px;
  max-height: 180px;
  border-radius: var(--void-radius-sm);
  object-fit: contain;
`;

/** 时间行 */
export const TimeRow = styled.div<{ $mine: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-3);

  ${({ $mine }) =>
    $mine ? 'align-self: flex-end;' : 'align-self: flex-start; margin-left: 36px;'}
`;

/** 朗读/动作按钮 */
export const InlineIconButton = styled.button<{ $phase?: 'idle' | 'loading' | 'playing' | 'failed' }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 0;
  padding: 0;
  background: transparent;
  font: inherit;
  line-height: 1;
  color: inherit;
  cursor: pointer;
  opacity: ${({ $phase }) => ($phase === 'playing' ? 1 : $phase === 'failed' ? 0.5 : 0.55)};
  transition: opacity 0.15s, color 0.15s;

  &:hover {
    opacity: 1;
  }

  ${({ $phase }) =>
    $phase === 'playing' ? 'color: var(--void-accent-cool); cursor: default;' : ''}
  ${({ $phase }) => ($phase === 'loading' ? 'cursor: default;' : '')}

  ${({ $phase }) =>
    $phase === 'loading'
      ? `
        &::before {
          content: '';
          box-sizing: border-box;
          width: 12px;
          height: 12px;
          border: 1.5px solid var(--void-border-soft);
          border-top-color: var(--void-fg-1);
          border-radius: 50%;
          animation: pet-chat-spin 0.8s linear infinite;
        }
      `
      : ''}

  @keyframes pet-chat-spin {
    to {
      transform: rotate(360deg);
    }
  }
`;

/** 动作图标 */
export const ActionIcon = styled.svg`
  display: block;
  width: 10px;
  height: 10px;
`;

/** 空态/加载提示 */
export const Hint = styled.div`
  color: var(--void-fg-2);
  font-size: ${FontSize.Small};
`;

/** 错误行 */
export const ErrorRow = styled.div`
  flex: 0 0 auto;
  color: var(--void-status-error);
  font-size: ${FontSize.Small};
`;

/** 输入区（一体化圆角容器） */
export const ComposerWrap = styled.div<{ $dragOver: boolean }>`
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px 6px;
  border: 1px solid
    ${({ $dragOver }) => ($dragOver ? 'var(--void-accent-cool)' : 'var(--void-border-soft)')};
  border-radius: var(--void-radius-xl);
  background: var(--void-bg-1);

  &:focus-within {
    border-color: var(--void-accent-cool);
  }
`;

/** 待发送预览行 */
export const PreviewRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 预览图 */
export const PreviewImg = styled.img`
  width: 48px;
  height: 48px;
  object-fit: cover;
  border-radius: var(--void-radius-sm);
  border: 1px solid var(--void-border-soft);
`;

/** 预览尺寸文字 */
export const PreviewMeta = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-2);
`;

/** 输入栏 */
export const ComposerBar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 附图 pill */
export const AttachLabel = styled.label`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: 1px solid var(--void-border-soft);
  border-radius: 999px;
  padding: 4px 12px;
  font-size: ${FontSize.Small};
  color: var(--void-fg-1);
  cursor: pointer;
  user-select: none;

  &:hover {
    background: var(--void-bg-2);
  }
`;

/** 隐藏文件输入 */
export const HiddenFile = styled.input`
  display: none;
`;

/** 弹性占位 */
export const ComposerSpacer = styled.span`
  flex: 1 1 auto;
`;

/** 圆形发送键 */
export const SendButton = styled.button`
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 50%;
  background: var(--void-accent-cool);
  color: var(--void-on-accent);
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--void-accent-glow);
  }

  &:disabled {
    opacity: 0.45;
    cursor: default;
  }
`;

/** 发送转圈 */
export const SendSpinner = styled.span`
  box-sizing: border-box;
  width: 12px;
  height: 12px;
  border: 1.5px solid transparent;
  border-top-color: currentColor;
  border-right-color: currentColor;
  border-radius: 50%;
  animation: pet-chat-spin 0.8s linear infinite;

  @keyframes pet-chat-spin {
    to {
      transform: rotate(360deg);
    }
  }
`;

/** 输入框 */
export const TextArea = styled.textarea<{ $busy?: boolean }>`
  width: 100%;
  resize: none;
  border: none;
  background: transparent;
  color: ${({ $busy }) => ($busy ? 'var(--void-fg-2)' : 'var(--void-fg-0)')};
  padding: 0;
  min-height: 44px;
  max-height: 140px;
  overflow-y: auto;
  font-size: ${FontSize.Medium};
  line-height: 1.6;
  outline: none;

  &::placeholder {
    color: var(--void-fg-2);
  }
`;

/** 图片放大遮罩 */
export const Lightbox = styled.div`
  position: absolute;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--void-bg-0) 82%, transparent);
  cursor: zoom-out;
`;

/** 放大图片 */
export const LightboxImage = styled.img`
  max-width: 88%;
  max-height: 88%;
  object-fit: contain;
  border-radius: var(--void-radius-md);
`;
