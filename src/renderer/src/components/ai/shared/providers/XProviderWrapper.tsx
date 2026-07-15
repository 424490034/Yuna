// info XProviderWrapper — 使用 @ant-design/x 的 XProvider + antd ConfigProvider 包裹子组件
// info 根据 useUserThemeContext 动态切换 darkAlgorithm / defaultAlgorithm，保证 AI 对话 UI 适配深色/浅色主题
// info 参考实现：features/wallpaper/themes/macos/index.tsx MacOSThemeWrapper

import { useMemo } from 'react';
import { XProvider } from '@ant-design/x';
import { ConfigProvider, theme as antdTheme } from 'antd';
import type { ThemeConfig } from 'antd';
import type { ReactNode } from 'react';
import { Theme } from '../../../../consts/theme';
import { useUserThemeContext } from '../../../../providers/userThemeConfig';

// info 组件 Props 定义
export interface XProviderWrapperProps {
  // info 需要被 Provider 包裹的子节点
  children: ReactNode;
}

// info XProviderWrapper 组件：根据当前主题动态注入 algorithm + token
export const XProviderWrapper: React.FC<XProviderWrapperProps> = ({ children }) => {
  const { theme } = useUserThemeContext();

  // info 根据主题选择 antd 算法（深色用 darkAlgorithm，浅色用 defaultAlgorithm）
  const algorithm = useMemo(
    () => (theme === Theme.Dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm),
    [theme],
  );

  // info 动态构建主题配置：algorithm 会让 antd/x 组件自动适配深浅色
  const themeConfig = useMemo<ThemeConfig>(
    () => ({
      algorithm,
      token: {
        // info 主色保持一致
        colorPrimary: '#2c68ff',
        // info 圆角
        borderRadius: 8,
      },
    }),
    [algorithm],
  );

  return (
    <ConfigProvider theme={themeConfig}>
      <XProvider theme={themeConfig}>
        {children}
      </XProvider>
    </ConfigProvider>
  );
};
