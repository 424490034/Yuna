import React from 'react';
import { render, screen } from '@testing-library/react';

// info Mock @ant-design/x 的 XProvider，验证 wrapper 是否正确调用并透传 children
// info XProvider 内部存在深层 ESM 依赖（refractor/react-syntax-highlighter），Jest 无法直接解析
// info 此处只验证 wrapper 行为，XProvider 本身由库作者保证
const mockXProvider = jest.fn(({ children }: { children: React.ReactNode }) => (
  <div data-testid="mock-x-provider">{children}</div>
));

jest.mock('@ant-design/x', () => ({
  XProvider: mockXProvider,
}));

// info 在 mock 声明后导入被测组件
import { XProviderWrapper } from '../XProviderWrapper';

// info 测试 XProviderWrapper 组件
describe('测试 XProviderWrapper 组件', () => {
  // info 每个测试前重置 mock 调用记录
  beforeEach(() => {
    mockXProvider.mockClear();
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
  it('调用 XProvider 包裹 children', () => {
    render(
      <XProviderWrapper>
        <span data-testid="wrapped-child">被包裹内容</span>
      </XProviderWrapper>
    );

    // info 断言 XProvider 被调用
    expect(mockXProvider).toHaveBeenCalledTimes(1);
    // info 断言 children 出现在输出中
    expect(screen.getByTestId('wrapped-child')).toBeInTheDocument();
  });

  // info 验证 XProvider 接收到 theme 配置
  it('向 XProvider 传入 theme 配置', () => {
    render(
      <XProviderWrapper>
        <span>内容</span>
      </XProviderWrapper>
    );

    // info 断言 XProvider 被调用时携带了 theme 属性
    expect(mockXProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        theme: expect.objectContaining({
          token: expect.objectContaining({
            colorPrimary: expect.any(String),
          }),
        }),
        children: expect.anything(),
      }),
      expect.anything()
    );
  });

  // info 验证多个 children 嵌套场景
  it('正确渲染嵌套的多个 children', () => {
    render(
      <XProviderWrapper>
        <span data-testid="child-a">内容A</span>
        <span data-testid="child-b">内容B</span>
      </XProviderWrapper>
    );

    // info 断言两个子节点都存在
    expect(screen.getByTestId('child-a')).toBeInTheDocument();
    expect(screen.getByTestId('child-b')).toBeInTheDocument();
  });

  // info 验证未传入实际 children 时不崩溃
  it('未传入 children 时不崩溃', () => {
    const { container } = render(<XProviderWrapper>{null}</XProviderWrapper>);

    // info 断言容器存在且不报错
    expect(container).not.toBeNull();
  });
});
