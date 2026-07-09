import { createGlobalStyle } from 'styled-components';

export const GlobalCss = createGlobalStyle`
  --edge-menu-background: #1f1f1f;

  .ant-message {
    z-index: 99999 !important;
  }

html,
body,
body > div,
#root {
  margin: 0;
  font-family: 'PingFang SC',
  'PingFang TC',
  'PingFang HK',
  'Microsoft Yahei',
  -apple-system,
  BlinkMacSystemFont,
  'Segoe UI',
  Roboto,
  Oxygen,
  Ubuntu,
  Cantarell,
  'Fira Sans',
  'Droid Sans',
  'Helvetica Neue',
  sans-serif;

  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;

  height: 100vh;
  width: 100vw;
  border-radius: 15px;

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

  @keyframes unfold-show-ani {
    0% {
        opacity: 0;
        position: absolute;
        z-index:-5;
    }
    80% {
        opacity: 0;
        position: relative;
        z-index:1;
    }
    100% {
        opacity: 1;
    }
}
`;
