// info XProviderWrapper — 使用 @ant-design/x 的 XProvider + antd ConfigProvider 包裹子组件
// info 根据 useAiSharedThemeContext 动态切换 darkAlgorithm / defaultAlgorithm，保证 AI 对话 UI 适配深色/浅色主题
// info 结构与 features/wallpaper/themes/macos/index.tsx 的 MacOSThemeWrapper 保持一致

import { useEffect, useMemo } from 'react';
import { XProvider } from '@ant-design/x';
import { App as AntdApp, ConfigProvider, theme as antdTheme } from 'antd';
// info 主题主色出口（保证 antd token 与 CSS 变量 --primary 同源）
import { getAiSharedPrimaryColor } from './AiSharedThemeProvider';
import type { ThemeConfig } from 'antd';
import type { ReactNode } from 'react';
import { Theme } from '../../../../consts/theme';
import { useAiSharedThemeContext } from './AiSharedThemeProvider';
// info 主题化反馈实例桥（将 App 上下文实例绑定给非组件模块使用）
import { bindAiSharedFeedback } from './useAiSharedStatic';

// info 反馈实例绑定器 — 将 antd App 上下文的 modal/message 绑定到模块级桥
const StaticFeedbackBinder: React.FC = () => {
  // 读取 App 上下文的主题化实例
  const app = AntdApp.useApp();

  // info 挂载时绑定，卸载时解绑（回退静态方法）
  useEffect(() => {
    bindAiSharedFeedback(app.modal, app.message);
    return () => bindAiSharedFeedback();
  }, [app]);

  return null;
};

// info 组件 Props 定义
export interface XProviderWrapperProps {
  // info 需要被 Provider 包裹的子节点
  children: ReactNode;
}

// info XProviderWrapper 组件：根据当前主题动态注入 algorithm + token
export const XProviderWrapper: React.FC<XProviderWrapperProps> = ({ children }) => {
  const { theme } = useAiSharedThemeContext();

  // info 根据主题选择 antd 算法（深色用 darkAlgorithm，浅色用 defaultAlgorithm）
  const algorithm = useMemo(
    () => (theme === Theme.Dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm),
    [theme],
  );

  // info 动态构建主题配置：algorithm 让 antd/x 组件自动适配深浅色，主色与 CSS 变量同源
  const themeConfig = useMemo<ThemeConfig>(
    () => ({
      algorithm,
      token: {
        // info 主色保持一致（源自 AiSharedThemeProvider 主色基准分量）
        colorPrimary: getAiSharedPrimaryColor(theme === Theme.Dark),
        // info 圆角
        borderRadius: 8,
      },
    }),
    [algorithm, theme],
  );

  return (
    <ConfigProvider theme={themeConfig}>
      <XProvider theme={themeConfig}>
        {/* info 注入 antd App 上下文，使 useApp 的 modal/message/notification 跟随当前主题算法 */}
        <AntdApp component={false}>
          {/* info 将主题化实例绑定到模块级桥，供非组件模块通过 getAiSharedStatic 使用 */}
          <StaticFeedbackBinder />
          {children}
        </AntdApp>
      </XProvider>
    </ConfigProvider>
  );
};
