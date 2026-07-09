import React from 'react';
import { render, screen } from '@testing-library/react';
import { TextLabel } from '../TextLabel';

it('测试标题为2个字符时,拆分展示', () => {
  render(<TextLabel text="名词" />);

  expect(screen.queryByText('名词')).toBeNull();
});

it('测试标题非2个字符时,正常展示', () => {
  render(<TextLabel text="客户名称" />);

  expect(screen.getByText('客户名称')).not.toBeNull();
});

it('测试标题传入不需要拆分时,正常展示2个字符字段', () => {
  render(<TextLabel text="客户" isNoSplitText />);

  expect(screen.getByText('客户')).not.toBeNull();
});
