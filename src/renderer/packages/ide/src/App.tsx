/**
 * ide - IDE 独立页面根组件
 * 配置 HashRouter 路由 + 全局 Provider 包裹 + 菜单路由挂载
 */
import {
  HashRouter as Router,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom';
import { Main } from './Main';
import { Menus, MenusPath } from './consts/menu';
import { getMenuRoutes } from './utils/menu';
import { UserThemeProvider } from './providers/userThemeConfig';
import React, { useEffect, useState } from 'react';
import { App as AntdApp, ConfigProvider } from 'antd';
import { IdeLayout } from './features/ide';
import { useAntdThemeConfig } from './features/yuna/utils/useAntdThemeConfig';
import { antdLocaleOf, ANTD_LOCALE_EVENT } from '../../agent-chat/src/utils/antdLocale';
import { normalizeLocale } from '../../agent-chat/src/i18n/createTranslate';
import { axiosInstance } from './config/setupAxios';

/** IDE 根组件 */
export default function App() {
  // antd 主题跟随 Yuna --void-* 令牌（首帧同步读取，后续节流跟随主题变化，共享主题观察器）
  const antdThemeConfig = useAntdThemeConfig();
  // antd 语言包跟随 IDE 语言设置（组件内置文案：分页/空态/日期与静态 Modal.confirm 等）
  const [antdLocale, setAntdLocale] = useState(antdLocaleOf('zh-CN'));

  // info 同步 antd 全局配置：静态 message/Modal/notification 在 React 树外渲染，
  // info 必须通过 ConfigProvider.config 注入主题，否则会回落到 antd 默认深色
  useEffect(() => {
    ConfigProvider.config({ theme: antdThemeConfig });
  }, [antdThemeConfig]);

  // info 挂载直读 IDE 语言设置初始化 antd 语言包（与 monacoNls 同口径 settings.language；
  // info nodeServer 不可达或未保存过时保持 zh-CN 默认），之后由 setLocale 事件驱动同步
  useEffect(() => {
    let cancelled = false;
    axiosInstance
      .post('/ide/settings/rpc', { action: 'get' })
      .then((resp) => {
        if (cancelled) {
          return;
        }
        const payload = resp.data as { settings?: { language?: unknown } } | null;
        setAntdLocale(antdLocaleOf(normalizeLocale(payload?.settings?.language)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // info 监听 yuna I18nProvider setLocale 派发的语言同步事件，antd 语言包跟随切换
  useEffect(() => {
    const handler = (evt: Event): void => {
      setAntdLocale(antdLocaleOf(normalizeLocale((evt as CustomEvent).detail)));
    };
    window.addEventListener(ANTD_LOCALE_EVENT, handler);
    return () => {
      window.removeEventListener(ANTD_LOCALE_EVENT, handler);
    };
  }, []);

  return (
    <Router>
      <Routes>
        <Route
          path="/"
          element={
            <ConfigProvider theme={antdThemeConfig} locale={antdLocale}>
              <AntdApp style={{ height: '100%', width: '100%' }}>
                <UserThemeProvider>
                  <Main />
                </UserThemeProvider>
              </AntdApp>
            </ConfigProvider>
          }
        >
          {/* 全屏独立路由：Yuna 与本地 LLM 管理页不套 IdeLayout 外壳 */}
          {getMenuRoutes(
            Menus.filter(
              (menu) =>
                menu.path === MenusPath.Yuna || menu.path === MenusPath.LocalLlm,
            ),
          )}
          <Route element={<IdeLayout />}>
            {getMenuRoutes(
              Menus.filter((menu) => menu.path !== MenusPath.Yuna),
            )}
          </Route>
          {/* 根路径兜底重定向：直接打开 IDE 入口（无 hash）时进入 Yuna 静态页，避免渲染空壳 */}
          <Route index element={<Navigate replace to={MenusPath.Yuna} />} />
        </Route>
        {/* 未知路径兜底：统一回 Yuna 主工作区（含历史 /async 等失效链） */}
        <Route path="*" element={<Navigate replace to={MenusPath.Yuna} />} />
      </Routes>
    </Router>
  );
}
