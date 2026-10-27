import type { ReactNode } from 'react';
import type { Theme } from '../../../consts/theme';

// Yuna 作用域根节点属性
export interface YunaScopeProps {
  // 主应用当前主题，用于映射面板配色
  theme: Theme;
  // 作用域内渲染的面板内容
  children: ReactNode;
}

// Yuna 国际化包装组件属性
export interface YunaI18nProviderProps {
  // 需要访问 yuna I18n 上下文的内容
  children: ReactNode;
}
