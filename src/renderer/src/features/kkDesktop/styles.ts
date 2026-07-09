import styled, { createGlobalStyle } from 'styled-components';
import { LyricsOverlay } from '../wallpaper/components/kk/components/LyricsOverlay';
import { Color } from '../../styles/Color';
import { FontSize } from '../../styles/FontSize';
import { FontWeight } from '../../styles/FontWeight';

/** 透明窗口全局样式 */
export const TransparentWindowStyle = createGlobalStyle`
  html,
  body,
  #root,
  .App {
    background: transparent !important;
  }

  body::before {
    background: transparent !important;
  }
`;

/** 桌面舞台容器 */
export const DesktopStage = styled.div`
  width: 100vw;
  height: 100vh;
  box-sizing: border-box;
  background: transparent;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: ${Color.White};
  user-select: none;
  -webkit-app-region: no-drag;
`;

/** 精灵球 + 工具栏区域 */
export const OrbArea = styled.div`
  position: relative;
  width: 180px;
  min-height: 180px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
`;

/** 悬浮交互区域 */
export const HoverControlArea = styled.div`
  position: absolute;
  top: 50%;
  left: 50%;
  width: 180px;
  height: 180px;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 10px;
  box-sizing: border-box;
  pointer-events: none;
  z-index: 3;
  -webkit-app-region: no-drag;

  > * {
    pointer-events: auto;
  }
`;

/** 精灵球层 */
export const OrbLayer = styled.div`
  position: relative;
  z-index: 2;
  pointer-events: auto;
  -webkit-app-region: no-drag;
`;

/** 状态文字 */
export const StatusText = styled.div`
  max-width: 320px;
  min-height: 20px;
  padding: 5px 10px;
  border-radius: 999px;
  background: ${Color.EdgeOverlayBackground};
  color: ${Color.EdgeWhiteAlpha90};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  backdrop-filter: blur(10px);
  pointer-events: none;
  opacity: 0.95;
  animation: kk-status-fade 3s ease forwards;
  transition: opacity 0.3s ease;

  @keyframes kk-status-fade {
    0%, 70% {
      opacity: 0.95;
    }
    100% {
      opacity: 0;
    }
  }
`;

/** 字幕区域容器（绝对定位底部） */
export const LyricsArea = styled.div`
  position: absolute;
  bottom: calc(50% + 122px);
  left: 50%;
  width: 360px;
  transform: translateX(-50%);
  display: flex;
  justify-content: center;
  pointer-events: none;
  z-index: 10;
`;

/** 桌面字幕覆盖层 */
export const DesktopLyricsOverlay = styled(LyricsOverlay)`
  position: relative;
  bottom: auto;
  left: auto;
  transform: none;
`;
