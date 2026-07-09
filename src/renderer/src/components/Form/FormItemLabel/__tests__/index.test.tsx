import { PlayCircleOutlined } from '@ant-design/icons';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { FormItemLabel } from '../index';

describe('测试封装表单Label组件', () => {
  it('测试封装表单Label组件文案展示', () => {
    render(<FormItemLabel text="测试文案" />);

    expect(screen.getByText('测试文案')).not.toBeNull();
  });

  it('测试封装表单Label组件icon展示', () => {
    render(
      <FormItemLabel
        text="测试文案"
        icon={<PlayCircleOutlined data-testid="test-label-icon" />}
      />
    );

    expect(screen.getAllByTestId('test-label-icon')).not.toBeNull();
  });

  it('测试封装表单Label组件必填符号展示', () => {
    render(<FormItemLabel text="测试文案" isRequired />);

    expect(screen.getByText('*')).not.toBeNull();
  });
});
