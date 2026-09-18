/** ide 独立页面 — 全局样式 */
import { createGlobalStyle } from 'styled-components';
import { FontFamily } from './styles/FontFamily';

/** 全局基础样式 */
export const GlobalCss = createGlobalStyle`
  .ant-message {
    z-index: 99999 !important;
  }

  html,
  body,
  body > div,
  #root {
    margin: 0;
    font-family: ${FontFamily.system};

    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;

    height: 100vh;
    width: 100vw;
    overflow: hidden;
  }

  div::-webkit-scrollbar {
    width: 5px;
    height: 5px;
  }

  div::-webkit-scrollbar-track {
    border-radius: 10px;
    background-color: transparent;
  }

  div::-webkit-scrollbar-thumb {
    border-radius: 10px;
    background-color: #ccc;
  }
`;
