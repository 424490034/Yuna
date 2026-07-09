import { QRCode } from 'antd';
import React, { useCallback, useEffect } from 'react';
import { createGlobalStyle } from 'styled-components';
import Logo from '../assets/logo.png';

type ErrorFallbackProps = {
  error: {
    message: string;
  };
  resetErrorBoundary: () => void;
};

export function ErrorFallback({
  error,
  resetErrorBoundary,
}: ErrorFallbackProps) {
  const handleRegister = useCallback(() => {
    const percentageElement = document.getElementById('percentage');
    let percentage = 0;

    function process() {
      percentage += parseInt(Math.random() * 10 + '');
      if (percentage > 100) {
        percentage = 100;
      }
      if (percentageElement) {
        percentageElement.innerText = `${percentage}`;
        if (percentage >= 95) {
          resetErrorBoundary();
        }
      }
      processInterval();
    }

    function processInterval() {
      setTimeout(process, Math.random() * (1000 - 500) + 500);
    }
    processInterval();
  }, [resetErrorBoundary]);

  useEffect(() => {
    handleRegister();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div>
      <meta charSet="UTF-8" />
      <title>404 - 页面</title>
      {/* partial:index.partial.html */}
      <div id="page">
        <GlobalCss />
        <div id="container">
          <h1>:(</h1>
          <h2>
            你的电脑出了问题，需要重启。我们只是
            收集一些错误信息，然后我们将为您重启。
          </h2>
          <h2>
            <span id="percentage">0</span>% 完成
          </h2>
          <div id="details">
            <div id="qr">
              <div id="image">
                <QRCode
                  errorLevel="H"
                  value="https://github.com/424490034"
                  icon={Logo}
                />
              </div>
            </div>
            <div id="stopcode">
              <h4>
                有关此问题和可能修复的详细信息，请访问
                <br />{' '}
                <a href="https://github.com/424490034">
                  https://github.com/424490034
                </a>{' '}
              </h4>
              <h5>
                如果你打电话给技术支持人员，告诉他们以下信息:
                <br />
                错误内容: {error.message}
              </h5>
              <button onClick={resetErrorBoundary}>立即刷新</button>
            </div>
          </div>
        </div>
      </div>
      {/* partial */}
    </div>
  );
}

const GlobalCss = createGlobalStyle`

  body {
  font-family: Segoe UI;
  background: #3973aa !important;
  color: #fefeff !important;
  height: 100vh;
  margin: 0;
}

#page {
  display: table;
  height: 100%;
  margin: 0 auto;
  margin-top: -10px;
  width: 70%;
  font-size: 1.9vw;
}

#container {
  display: table-cell;
  vertical-align: middle;
}

h1,
h2,
h3,
h4,
h5 {
  font-weight: normal;
  padding: 0;
  margin: 25px 0;
  margin-top: 0;
  font-weight: 300;
}

h1 {
  font-size: 6rem;
  margin-bottom: 10px;
}

h2 {
  font-size: 21px;
}

h4 {
  font-size: 18px;
  line-height: 1.5em;
}

h5 {
  line-height: 22px;
  font-size: 14px;
  font-weight: 400;
}

#details {
  display: flex;
  flex-flow: row;
  flex-wrap: nowrap;
  padding-top: 10px;
}

#qr {
  flex: 0 1 auto;
}

#image {
  background: white;
  padding: 5px;
  line-height: 0;
}

#image img {
  width: 9.8em;
  height: 9.8em;
}

#stopcode {
  padding-left: 10px;
  flex: 1 1 auto;
}

@media (min-width: 840px) {
  #page {
    font-size: 140%;
    width: 800px;
  }
}

a {
  color: #e1f0ff;
}

`;
