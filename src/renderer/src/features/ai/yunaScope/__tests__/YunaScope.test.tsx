import React, { type ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { Theme } from '../../../../consts/theme';
import { useI18n } from '../../../../../packages/ide/src/features/yuna/panelEntry';
import type { I18nProvider as PanelEntryI18nProvider } from '../../../../../packages/ide/src/features/yuna/panelEntry';
import { YunaScope } from '../YunaScope';
import { YunaI18nProvider } from '../YunaI18nProvider';

/*
 * 面板入口 mock：yuna 完整闭包含 `import.meta.env` 与 worker 动态导入，
 * jsdom + ts-jest（CJS）无法加载，故用等价最小 I18n 契约替代；
 * 组件是否真的从 panelEntry 接入 I18nProvider 由下方静态断言覆盖。
 */
jest.mock('../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  // 取真实 React，避免 mock 模块丢失 hooks 实例
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  // 最小 I18n 上下文，结构与 yuna 公开契约一致
  const MockI18nContext = ReactActual.createContext<null | {
    t: (key: string) => string;
  }>(null);

  return {
    // 等价 I18n Provider：向下提供 t 函数
    I18nProvider: ({ children }: { children: ReactNode }) =>
      ReactActual.createElement(
        MockI18nContext.Provider,
        { value: { t: (key: string) => key } },
        children,
      ),
    // 等价 useI18n：Provider 缺失时抛出与 yuna 一致的错误
    useI18n: () => {
      const value = ReactActual.useContext(MockI18nContext);
      if (!value) {
        throw new Error('useI18n must be used within I18nProvider');
      }
      return value;
    },
  };
});

// 消费 I18n 上下文的测试组件：断言 t 函数可用
const I18nConsumer: React.FC = () => {
  // 从 yuna I18n 上下文取出翻译函数
  const { t } = useI18n();
  // 暴露 t 的类型供断言
  return <span data-testid="i18n-t-type">{typeof t}</span>;
};

// YunaI18nProvider 的源码路径，用于静态断言唯一引入入口
const PROVIDER_SOURCE_PATH = path.resolve(__dirname, '..', 'YunaI18nProvider.tsx');

describe('YunaScope', () => {
  // 亮色主题应映射为 light 配色
  it('Theme.White 渲染 data-color-scheme="light"', () => {
    // 渲染亮色作用域根
    const { container } = render(
      <YunaScope theme={Theme.White}>
        <span>亮色内容</span>
      </YunaScope>,
    );
    // 取根节点
    const root = container.firstElementChild;
    expect(root).not.toBeNull();
    expect(root).toHaveClass('yuna-scope');
    expect(root).toHaveAttribute('data-ui-style', 'mac-codex');
    expect(root).toHaveAttribute('data-color-scheme', 'light');
  });

  // 暗色主题应映射为 dark 配色
  it('Theme.Dark 渲染 data-color-scheme="dark"', () => {
    // 渲染暗色作用域根
    const { container } = render(
      <YunaScope theme={Theme.Dark}>
        <span>暗色内容</span>
      </YunaScope>,
    );
    // 取根节点
    const root = container.firstElementChild;
    expect(root).not.toBeNull();
    expect(root).toHaveClass('yuna-scope');
    expect(root).toHaveAttribute('data-ui-style', 'mac-codex');
    expect(root).toHaveAttribute('data-color-scheme', 'dark');
  });

  // children 必须原样渲染在作用域内
  it('正常渲染 children', () => {
    render(
      <YunaScope theme={Theme.White}>
        <span>面板子内容</span>
      </YunaScope>,
    );
    expect(screen.getByText('面板子内容')).toBeInTheDocument();
  });

  // fullHeight 可选属性：类型声明存在，开启后根类名/data 属性不丢失（撑满语义由样式层生效）
  it('fullHeight 开启时根节点仍为 yuna-scope', () => {
    const scopeSource = readFileSync(path.resolve(__dirname, '..', 'YunaScope.tsx'), 'utf8');
    const typeSource = readFileSync(path.resolve(__dirname, '..', 'types.ts'), 'utf8');
    expect(typeSource).toContain('fullHeight?: boolean');
    expect(scopeSource).toContain('$fullHeight');

    const { container } = render(
      <YunaScope theme={Theme.Dark} fullHeight>
        <span>面板撑满内容</span>
      </YunaScope>,
    );
    const root = container.firstElementChild;
    expect(root).toHaveClass('yuna-scope');
    expect(root).toHaveAttribute('data-color-scheme', 'dark');
    expect(screen.getByText('面板撑满内容')).toBeInTheDocument();
  });
});

describe('YunaI18nProvider', () => {
  // Provider 内 useI18n 应可用且返回翻译函数
  it('Provider 内 useI18n 可用', () => {
    render(
      <YunaI18nProvider>
        <I18nConsumer />
      </YunaI18nProvider>,
    );
    expect(screen.getByTestId('i18n-t-type')).toHaveTextContent('function');
  });

  // 生产实现只能从 panelEntry 接入 yuna 模块
  it('仅从 panelEntry 引入 I18nProvider', () => {
    // 读取组件源码
    const source = readFileSync(PROVIDER_SOURCE_PATH, 'utf8');
    // 引入入口必须收敛到唯一合法门面
    expect(source).toContain("from '../../../../packages/ide/src/features/yuna/panelEntry'");
    // 不得出现其它 yuna 深链
    expect(source).not.toMatch(/features\/yuna\/(?!panelEntry)/);
  });

  // 编译期契约：panelEntry 导出的 I18nProvider 必须接受 children（仅类型引用，无运行时依赖）
  it('panelEntry 的 I18nProvider 接受 children', () => {
    // 若入口 Provider 的 props 不含 children，此处编译失败
    const props: React.ComponentProps<typeof PanelEntryI18nProvider> = { children: null };
    expect(props).toHaveProperty('children');
  });
});
