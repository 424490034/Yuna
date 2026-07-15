// info XProviderWrapper — 使用 @ant-design/x 的 XProvider 包裹子组件
// info 将项目主题颜色（Color.ts）映射到 XProvider 的 theme.token，保证 AI 对话 UI 与全局主题一致

import { XProvider } from '@ant-design/x';
import type { ThemeConfig } from 'antd';
import type { ReactNode } from 'react';
import { Color } from '../../../../styles/Color';

// info 组件 Props 定义
export interface XProviderWrapperProps {
  // info 需要被 XProvider 包裹的子节点
  children: ReactNode;
}

// info 构建主题 token 映射：将项目颜色变量映射到 antd/X 主题 token
const themeConfig: ThemeConfig = {
  token: {
    // info 主色
    colorPrimary: Color.Primary,
    // info 文本色
    colorText: Color.TextPrimary,
    colorTextSecondary: Color.TextSecondary,
    colorTextDescription: Color.TextDesc,
    // info 背景色
    colorBgContainer: Color.White,
    colorBgLayout: Color.Background,
    // info 状态色
    colorError: Color.Error,
    colorSuccess: Color.Success,
    colorWarning: Color.Warning,
    // info 边框色
    colorBorder: Color.BorderColor,
    colorBorderSecondary: Color.BorderColorTwo,
    // info 圆角
    borderRadius: 8,
  },
};

// info XProviderWrapper 组件：包裹 XProvider 并注入主题 token
export const XProviderWrapper: React.FC<XProviderWrapperProps> = ({ children }) => {
  return (
    <XProvider theme={themeConfig}>
      {children}
    </XProvider>
  );
};
