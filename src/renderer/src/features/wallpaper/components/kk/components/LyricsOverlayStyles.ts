import styled from 'styled-components';

/** 字幕容器样式 - 位于输入条上方 */
export const LyricsContainer = styled.div<{
  $visible: boolean;
  $fading: boolean;
}>`
  position: absolute;
  bottom: calc(50% + 120px);
  left: 50%;
  transform: ${({ $visible, $fading }) =>
    $fading
      ? 'translateX(-50%) translateY(10px) scale(0.95)'
      : $visible
        ? 'translateX(-50%) translateY(0) scale(1)'
        : 'translateX(-50%) translateY(-10px) scale(0.95)'};
  min-width: 200px;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 16px;
  pointer-events: none;
  z-index: 10;
  background: rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.15);
  opacity: ${({ $visible, $fading }) => ($fading ? 0 : $visible ? 1 : 0)};
  transition:
    opacity 0.8s cubic-bezier(0.4, 0, 0.2, 1),
    transform 0.8s cubic-bezier(0.4, 0, 0.2, 1);
`;

/** 字幕行样式 */
export const LyricLine = styled.div`
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.5px;
  line-height: 1.6;
  text-align: center;
  max-width: 360px;
  word-wrap: break-word;
  margin-bottom: 4px;
  text-shadow:
    0 0 2px #ffffff,
    0 0 8px #ffffff,
    0 0 16px rgba(255, 255, 255, 0.9),
    0 0 24px rgba(255, 255, 255, 0.7),
    0 0 32px rgba(255, 255, 255, 0.5),
    0 0 48px rgba(255, 255, 255, 0.3);
`;

/** 发送者样式 */
export const LyricSender = styled.div`
  font-size: 10px;
  font-weight: 400;
  opacity: 0.6;
  margin-bottom: 2px;
  text-shadow:
    0 0 6px rgba(255, 255, 255, 0.5),
    0 1px 2px rgba(0, 0, 0, 0.4);
`;

/** 字幕文本样式 */
export const LyricText = styled.span`
  /* 文本容器 */
`;

/** 系统消息样式 */
export const SystemMessage = styled.div`
  color: #ffffff;
  font-size: 11px;
  opacity: 0.8;
  text-shadow:
    0 0 6px rgba(255, 255, 255, 0.5),
    0 1px 2px rgba(0, 0, 0, 0.4);
`;
