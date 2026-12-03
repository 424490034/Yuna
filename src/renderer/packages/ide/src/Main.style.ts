/** ide 独立页面 — 全局样式 */
import { createGlobalStyle } from 'styled-components';
import { FontFamily } from './styles/FontFamily';

/** 全局基础样式 */
export const GlobalCss = createGlobalStyle`
  .ant-message {
    z-index: 99999 !important;
  }

  /* info 字体/抗锯齿作用于全部根级容器；尺寸/溢出只作用于窗口根 #root：
     antd 弹层（下拉/浮层/Modal）也挂载在 body 下，若用 body > div 通配会把弹层撑成整屏
     （实测顶部模型下拉被撑为 1200x800 并偏移出视口，完全不可用） */
  html,
  body,
  body > div,
  #root {
    margin: 0;
    font-family: ${FontFamily.system};

    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }

  html,
  body,
  #root {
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
