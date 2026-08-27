import React from 'react';
import { render, screen } from '@testing-library/react';

// info Mock @ant-design/x 的 XProvider，验证 wrapper 是否正确调用并透传 children
const mockXProvider = jest.fn(({ children }: { children: React.ReactNode }) => (
  <div data-testid="mock-x-provider">{children}</div>
));

// info Mock antd ConfigProvider
const mockConfigProvider = jest.fn(({ children }: { children: React.ReactNode }) => (
  <div data-testid="mock-config-provider">{children}</div>
));

jest.mock('@ant-design/x', () => ({
  XProvider: mockXProvider,
}));

// info App stub：提供 useApp 返回的 modal/message（StaticFeedbackBinder 消费）
const MockAntdApp = Object.assign(
  ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  {
    useApp: () => ({
      modal: {},
      message: {},
    }),
  },
);

jest.mock('antd', () => ({
  ConfigProvider: mockConfigProvider,
  theme: {
    darkAlgorithm: 'dark',
    defaultAlgorithm: 'default',
  },
  App: MockAntdApp,
}));

// info Mock useAiSharedThemeContext — 默认浅色主题
const mockUseAiSharedThemeContext = jest.fn(() => ({
  theme: 'white',
  themeClassName: 'theme-white',
  updateTheme: jest.fn(),
}));

jest.mock('../AiSharedThemeProvider', () => ({
  // info 主色输出与真实实现保持同源（浅色 hsl(217 91% 59%) / 深色 hsl(217 91% 65%)）
  getAiSharedPrimaryColor: (isDark: boolean) =>
    `hsl(217 91% ${isDark ? 65 : 59}%)`,
  useAiSharedThemeContext: () => mockUseAiSharedThemeContext(),
}));

// info 在 mock 声明后导入被测组件
import { XProviderWrapper } from '../XProviderWrapper';

// info 测试 XProviderWrapper 组件
describe('测试 XProviderWrapper 组件', () => {
  // info 每个测试前重置 mock 调用记录
  beforeEach(() => {
    mockXProvider.mockClear();
    mockConfigProvider.mockClear();
    mockUseAiSharedThemeContext.mockReturnValue({
      theme: 'white',
      themeClassName: 'theme-white',
      updateTheme: jest.fn(),
    });
  });

  // info 验证 children 能被正确渲染
  it('正确渲染 children 内容', () => {
    const testContent = 'XProvider 子节点内容';

    render(
      <XProviderWrapper>
        <div data-testid="test-child">{testContent}</div>
      </XProviderWrapper>
    );

    // info 断言子节点文本存在
    expect(screen.getByTestId('test-child')).not.toBeNull();
    expect(screen.getByText(testContent)).toBeInTheDocument();
  });

  // info 验证 XProvider 被调用且 children 被透传
  it('调用 XProvider 和 ConfigProvider 包裹 children', () => {
    render(
      <XProviderWrapper>
        <span data-testid="wrapped-child">被包裹内容</span>
      </XProviderWrapper>
    );

    // info 断言两个 Provider 都被调用
    expect(mockConfigProvider).toHaveBeenCalledTimes(1);
    expect(mockXProvider).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('wrapped-child')).toBeInTheDocument();
  });

  // info 验证浅色主题使用 defaultAlgorithm
  it('浅色主题使用 defaultAlgorithm', () => {
    render(
      <XProviderWrapper>
        <span>内容</span>
      </XProviderWrapper>
    );

    const props = mockConfigProvider.mock.calls[0][0] as Record<string, unknown>;
    expect(props.theme).toMatchObject({
      algorithm: 'default',
    });
  });

  // info 验证深色主题使用 darkAlgorithm
  it('深色主题使用 darkAlgorithm', () => {
    mockUseAiSharedThemeContext.mockReturnValue({
      theme: 'dark',
      themeClassName: 'theme-dark',
      updateTheme: jest.fn(),
    });

    render(
      <XProviderWrapper>
        <span>内容</span>
      </XProviderWrapper>
    );

    const props = mockConfigProvider.mock.calls[0][0] as Record<string, unknown>;
    expect(props.theme).toMatchObject({
      algorithm: 'dark',
    });
  });

  // info 验证 XProvider 接收到 theme 配置
  it('向 XProvider 传入 theme 配置', () => {
    render(
      <XProviderWrapper>
        <span>内容</span>
      </XProviderWrapper>
    );

    const props = mockXProvider.mock.calls[0][0] as Record<string, unknown>;
    expect(props.theme).toMatchObject({
      token: expect.objectContaining({
        // info 浅色主题主色与 CSS 变量 --primary 同源
        colorPrimary: 'hsl(217 91% 59%)',
      }),
    });
    expect(props).toHaveProperty('children');
  });

  // info 验证多个 children 嵌套场景
  it('正确渲染嵌套的多个 children', () => {
    render(
      <XProviderWrapper>
        <span data-testid="child-a">内容A</span>
        <span data-testid="child-b">内容B</span>
      </XProviderWrapper>
    );

    expect(screen.getByTestId('child-a')).toBeInTheDocument();
    expect(screen.getByTestId('child-b')).toBeInTheDocument();
  });

  // info 验证未传入实际 children 时不崩溃
  it('未传入 children 时不崩溃', () => {
    const { container } = render(<XProviderWrapper>{null}</XProviderWrapper>);

    expect(container).not.toBeNull();
  });
});