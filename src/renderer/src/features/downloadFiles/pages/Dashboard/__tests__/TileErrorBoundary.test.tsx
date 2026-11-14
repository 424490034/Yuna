import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { TileErrorBoundary } from '../components/TileErrorBoundary';

/** 是否抛出错误 */
let shouldThrow = true;

/**
 * 测试用异常组件
 * @returns 正常内容
 */
const Thrower: React.FC = () => {
  if (shouldThrow) {
    throw new Error('tile boom');
  }
  return <span>正常内容</span>;
};

describe('TileErrorBoundary', () => {
  // 屏蔽 React 错误日志
  let consoleSpy: jest.SpyInstance;

  beforeEach(() => {
    shouldThrow = true;
    consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  it('捕获磁贴异常并展示降级提示', () => {
    render(
      <TileErrorBoundary tile="引擎">
        <Thrower />
      </TileErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('引擎磁贴加载失败');
    expect(screen.getByText('该磁贴已降级，其他磁贴不受影响')).toBeInTheDocument();
  });

  it('点击重试后重新渲染子组件', () => {
    render(
      <TileErrorBoundary tile="引擎">
        <Thrower />
      </TileErrorBoundary>,
    );

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: '重试' }));

    expect(screen.getByText('正常内容')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
