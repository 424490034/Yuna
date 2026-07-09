import { render, screen } from '@testing-library/react';
import React from 'react';
import { RegexInput } from '../index';

it('测试未传入正则时,正常使用', () => {
  render(<RegexInput value="caa1234" />);

  expect(screen.getByDisplayValue('caa1234')).not.toBe(undefined);
});
