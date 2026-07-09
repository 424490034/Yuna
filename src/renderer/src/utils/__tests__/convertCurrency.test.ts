import { convertCurrency } from '../convertCurrency';

describe('convertCurrency', () => {
  it('期望返回对应的大写金额,当需要金额转换时', () => {
    expect(convertCurrency('580694')).toBe('伍拾捌万零陆佰玖拾肆元整');
  });
  it('期望返回对应的大写带小数金额,当需要金额转换时', () => {
    expect(convertCurrency('580694.9658')).toBe(
      '伍拾捌万零陆佰玖拾肆元玖角陆分伍毫捌厘'
    );
    expect(convertCurrency('8805310798.65')).toBe(
      '捌拾捌亿零伍佰叁拾壹万零柒佰玖拾捌元陆角伍分'
    );
  });
});
