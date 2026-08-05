import { useMemo } from 'react';
import { XProvider } from '@ant-design/x';
import { ConfigProvider, theme } from 'antd';
import './styles/index.css';
import {
  ManageSettingsProvider,
  ThemeProvider,
  useTheme,
  DesktopProvider,
  ContextMenuProvider,
  DockMetricsProvider,
  WindowViewModeProvider,
  TickTimerProvider,
  OpenClawStatusProvider,
  WallpaperMediaConfigProvider,
} from './providers';
import { useRouteData } from '../../hooks/useRouteData';
import { ManageDesktopShell } from './components/ManageDesktopShell';
import { TotpVerifyGate } from '../../components/TotpVerify/TotpVerifyGate';

// info 默认壁纸标识（浏览器页面无路由参数时使用）
const DEFAULT_WALLPAPER_ID = 'primary';

/**
 * 综合管理页面主题桥接组件
 * 在 ThemeProvider 内部获取主题状态，配置 antd 与 X 组件库的算法
 */
const ManageThemeWrapper = () => {
  // info 当前主题模式
  const { theme: currentTheme } = useTheme();

  // info 根据主题选择 antd 算法
  const algorithm = useMemo(() => {
    const isDark = currentTheme === 'dark';
    return isDark ? theme.darkAlgorithm : theme.defaultAlgorithm;
  }, [currentTheme]);

  return (
    <ConfigProvider theme={{ algorithm }}>
      <XProvider theme={{ algorithm }}>
        <DesktopProvider>
          <ContextMenuProvider>
            <WindowViewModeProvider>
              <DockMetricsProvider>
                <TickTimerProvider>
                  <OpenClawStatusProvider>
                    <WallpaperMediaConfigProvider>
                      <ManageDesktopShell />
                    </WallpaperMediaConfigProvider>
                  </OpenClawStatusProvider>
                </TickTimerProvider>
              </DockMetricsProvider>
            </WindowViewModeProvider>
          </ContextMenuProvider>
        </DesktopProvider>
      </XProvider>
    </ConfigProvider>
  );
};

/**
 * 综合管理页面主入口
 * 组装完整的 Provider 链并渲染桌面外壳
 */
export const ManagePage = () => {
  // info 路由数据：获取壁纸标识
  const [, { getRouteData }] = useRouteData();

  // info 壁纸标识，缺省时使用默认值
  const wallpaperId =
    (getRouteData('wallpaperId') as string | null) ?? DEFAULT_WALLPAPER_ID;

  return (
    <ManageSettingsProvider wallpaperId={wallpaperId}>
      <ThemeProvider>
        <TotpVerifyGate>
          <ManageThemeWrapper />
        </TotpVerifyGate>
      </ThemeProvider>
    </ManageSettingsProvider>
  );
};
