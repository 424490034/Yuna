/**
 * chatWindow.styles — 对话窗外观（仅 --void-* 设计令牌，明暗主题自动适配）。
 *
 * 浮层挂桌宠窗根容器内（非 document.body），坐标由主进程铺放槽给定。
 */
import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';

/** 对话窗宽度（px；桌宠窗内浮层，避免遮住宠物本体） */
export const CHAT_WINDOW_WIDTH = 372;

/** 对话窗最大高度（px；内容超出时列表内滚动） */
export const CHAT_WINDOW_MAX_HEIGHT = 420;

/** 浮层外壳（no-drag 覆盖根容器继承；data-pet-hit 纳入穿透命中区） */
export const ChatShell = styled.div<{ $x: number; $y: number }>`
  position: absolute;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  width: ${CHAT_WINDOW_WIDTH}px;
  max-height: ${CHAT_WINDOW_MAX_HEIGHT}px;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-lg);
  background: color-mix(in srgb, var(--void-bg-1) 96%, transparent);
  box-shadow: var(--shadow-floating);
  backdrop-filter: blur(18px) saturate(140%);
  z-index: 120;
  -webkit-app-region: no-drag;
  overflow: hidden;
`;

/** 头部 */
export const ChatHeader = styled.div`
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--void-border-soft);
`;

/** 标题 */
export const ChatTitle = styled.span`
  flex: 0 0 auto;
  color: var(--void-fg-0);
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
`;

/** 头部提示（记忆轮数/错误） */
export const ChatHint = styled.span`
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--void-fg-3);
  font-size: ${FontSize.XSmall};
`;

/** 头部提示（危险态） */
export const ChatHintDanger = styled(ChatHint)`
  color: var(--void-status-danger);
`;

/** 头部小按钮 */
export const HeaderButton = styled.button`
  flex: 0 0 auto;
  padding: 3px 9px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--surface-control-bg);
  color: var(--void-fg-1);
  font-size: ${FontSize.XSmall};
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--surface-control-bg-hover);
    color: var(--void-fg-0);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 消息列表（唯一滚动区） */
export const MessageList = styled.div`
  flex: 1 1 auto;
  min-height: 120px;
  overflow-y: auto;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  scrollbar-width: thin;
  scrollbar-color: var(--void-scrollbar-thumb) transparent;

  &::-webkit-scrollbar {
    width: 8px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--void-scrollbar-thumb);
    border-radius: ${Radius.Full};
  }
`;

/** 空态引导 */
export const EmptyHint = styled.div`
  padding: 24px 10px;
  color: var(--void-fg-3);
  font-size: ${FontSize.Small};
  text-align: center;
`;

/** 轮次块（hover 显示删除按钮） */
export const RoundBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  position: relative;

  &:hover [data-round-delete] {
    opacity: 1;
  }
`;

/** 轮次删除按钮（默认半透明，hover 轮次时显现） */
export const RoundDelete = styled.button`
  position: absolute;
  top: 0;
  right: 0;
  opacity: 0;
  padding: 0 6px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--surface-control-bg);
  color: var(--void-fg-3);
  font-size: ${FontSize.XXSmall};
  cursor: pointer;
  transition: opacity 120ms ease;

  &:hover {
    color: var(--void-status-danger);
  }
`;

/** 单条气泡（role 分左右） */
export const Bubble = styled.div<{ $role: 'user' | 'assistant' }>`
  align-self: ${({ $role }) => ($role === 'user' ? 'flex-end' : 'flex-start')};
  max-width: 78%;
  padding: 6px 10px;
  border-radius: var(--void-radius-md);
  font-size: ${FontSize.Small};
  line-height: 1.5;
  word-break: break-word;
  white-space: pre-wrap;
  color: var(--void-fg-0);
  background: ${({ $role }) =>
    $role === 'user'
      ? 'color-mix(in srgb, var(--void-accent) 16%, var(--void-bg-2))'
      : 'var(--void-bg-3)'};
`;

/** 附件徽标（图片已随本轮派发） */
export const AttachmentBadge = styled.span`
  display: inline-block;
  margin-top: 3px;
  padding: 0 6px;
  border-radius: ${Radius.Full};
  background: var(--void-accent-soft);
  color: var(--void-accent-cool);
  font-size: ${FontSize.XXSmall};
`;

/** 画线分隔条（记忆窗口边界） */
export const WindowDivider = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--void-fg-3);
  font-size: ${FontSize.XXSmall};
  text-align: center;

  &::before,
  &::after {
    content: '';
    flex: 1 1 auto;
    height: 1px;
    background: var(--void-border-soft);
  }
`;

/** 发送中指示 */
export const SendingHint = styled.div`
  align-self: flex-start;
  padding: 2px 8px;
  color: var(--void-fg-3);
  font-size: ${FontSize.XSmall};
`;
