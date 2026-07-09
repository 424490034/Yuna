import { convertString } from '../convertString';

it('期望返回转换组装后的url字符串,当进行url模板拼接时', () => {
  const result = convertString('LayoutBackdropBackground', '--');

  expect(result).toBe('--layout-backdrop-background');
});
