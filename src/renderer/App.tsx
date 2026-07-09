/**
 * 猿平台 - Yuan Platform
 * 
 * 版权所有 (c) 2024 xuli
 * 
 * https://github.com/424490034
 * 
 * 本软件受中华人民共和国著作权法保护。
 * 未经授权，任何单位和个人不得复制、发行、表演、放映、广播、
 * 汇编、通过信息网络向公众传播本软件。
 * 
 * Main App component with routing configuration.
 */

import {
  HashRouter as Router,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom';
import { Main } from './Main';
import { Menus } from './src/consts/menu';
import { getMenuRoutes } from './src/utils/menu';
import { UserThemeProvider } from './src/providers/userThemeConfig';
import { SocketProvider } from './src/providers/socket';
import { ElectronStoreProvider } from './src/providers/store';
import { UserRequestProvider } from './src/providers/userRequestConfig';
import { UserTerminalConfigProvider } from './src/providers/userTerminalConfig';
import React from 'react';
import { GlobalConfigProvider } from './src/providers/globalConfig';

export default function App() {
  return (
    <Router>
      <Routes>
        <Route
          path="/"
          element={
            <GlobalConfigProvider>
              <UserTerminalConfigProvider>
                <SocketProvider>
                  <UserRequestProvider>
                    <ElectronStoreProvider>
                      <UserThemeProvider>
                        <Main />
                      </UserThemeProvider>
                    </ElectronStoreProvider>
                  </UserRequestProvider>
                </SocketProvider>
              </UserTerminalConfigProvider>
            </GlobalConfigProvider>
          }
        >
          {getMenuRoutes(Menus)}
        </Route>
        <Route path="*" element={<Navigate replace to="/" />} />
      </Routes>
    </Router>
  );
}
