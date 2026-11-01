import styled, { createGlobalStyle } from 'styled-components';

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

/** 桌宠窗口舞台容器 */
export const PetDesktopStage = styled.div`
  position: relative;
  width: 100vw;
  height: 100vh;
  box-sizing: border-box;
  background: transparent;
  overflow: hidden;
  user-select: none;
  -webkit-app-region: no-drag;
`;
