import styled from 'styled-components';
import { WhiteColor } from '../../../../../styles/Color';

/** 输入条容器 - 球体上方居中（工具栏上方，间距 12px） */
export const InputBarContainer = styled.div<{ $show: boolean }>`
  position: absolute;
  bottom: calc(50% + 84px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 4px;
  opacity: ${({ $show }) => ($show ? 1 : 0)};
  pointer-events: ${({ $show }) => ($show ? 'auto' : 'none')};
  transition: all 0.25s cubic-bezier(0.25, 0.46, 0.45, 0.94);
  z-index: 21;
`;

/** 消息输入框 */
export const MessageInput = styled.input`
  width: 160px;
  padding: 4px 10px;
  border: none;
  border-radius: 12px;
  background: rgba(255,255,255,0.85);
  font-size: 11px;
  outline: none;
  box-shadow: 0 2px 8px rgba(0,0,0,0.12);
  color: ${WhiteColor.TextPrimary};

  &::placeholder {
    color: ${WhiteColor.TextDesc};
  }

  &:focus {
    box-shadow: 0 2px 12px rgba(0,0,0,0.2);
  }
`;

/** 发送按钮 */
export const SendButton = styled.button`
  padding: 4px 8px;
  border: none;
  border-radius: 12px;
  background: rgba(255,255,255,0.85);
  font-size: 11px;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0,0,0,0.12);
  color: ${WhiteColor.TextPrimary};
  transition: all 0.15s ease;

  &:hover {
    background: ${WhiteColor.White};
    box-shadow: 0 2px 12px rgba(0,0,0,0.2);
  }

  &:active {
    transform: scale(0.95);
  }
`;
