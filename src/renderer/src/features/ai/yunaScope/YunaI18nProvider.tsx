import React from 'react';
import { I18nProvider } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaI18nProviderProps } from './types';

// yuna 国际化上下文包装：仅复用面板入口暴露的 I18nProvider
export const YunaI18nProvider: React.FC<YunaI18nProviderProps> = ({ children }) => (
  <I18nProvider>{children}</I18nProvider>
);
