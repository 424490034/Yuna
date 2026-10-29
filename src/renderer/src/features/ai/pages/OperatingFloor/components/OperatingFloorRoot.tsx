// info OperatingFloor 根组件：主题作用域 + yuna 翻译 + 两列主体
import React from 'react';
import { YunaScope } from '../../../yunaScope/YunaScope';
import { YunaI18nProvider } from '../../../yunaScope/YunaI18nProvider';
import { useUserThemeContext } from '../../../../../providers/userThemeConfig';
import { OperatingFloorContent } from './OperatingFloorContent';

// info 根组件实现
export const OperatingFloorRoot: React.FC = () => {
  // info 当前主应用主题
  const { theme } = useUserThemeContext();

  return (
    <YunaScope theme={theme} fullHeight>
      <YunaI18nProvider>
        <OperatingFloorContent theme={theme} />
      </YunaI18nProvider>
    </YunaScope>
  );
};
