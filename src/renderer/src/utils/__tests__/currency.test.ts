import {
  toCurrency,
  toCurrencyWithRetainTwoPoint,
  toCurrencyWithoutSeparator,
  toCurrencyWithSymbol,
  toFeeWithSymbol,
  moneyFixed,
} from '../currency';

describe('toCurrencyWithSymbol', () => {
  it('should return value with positive symbol given value > 0', () => {
    expect(toCurrencyWithSymbol(10.12)).toBe('+10.12');
  });

  it('should return value with negative symbol given value < 0', () => {
    expect(toCurrencyWithSymbol(-10.12)).toBe('-10.12');
  });

  it('should return zero given value = 0', () => {
    expect(toCurrencyWithSymbol(-0)).toBe('0');
  });
});

describe('toCurrency', () => {
  it('should return value with two decimal given value = 12.13123', () => {
    expect(toCurrency(12.13123)).toBe('12.13');
  });
});

describe('toCurrencyWithoutSeparator', () => {
  it('期望返回100.00，当传入 value 为100时', () => {
    expect(toCurrencyWithoutSeparator(100)).toBe('100.00');
  });

  it('期望返回100.10，当传入 value 为100.1时', () => {
    expect(toCurrencyWithoutSeparator(100.1)).toBe('100.10');
  });

  it('期望返回100.56，当传入 value 为100.56时', () => {
    expect(toCurrencyWithoutSeparator(100.56)).toBe('100.56');
  });

  it('期望返回100.51，当传入 value 为100.505时', () => {
    expect(toCurrencyWithoutSeparator(100.505)).toBe('100.51');
  });

  it('期望返回100.01，当传入 value 为100.007时', () => {
    expect(toCurrencyWithoutSeparator(100.007)).toBe('100.01');
  });

  it('期望返回100.00，当传入 value 为100.002时', () => {
    expect(toCurrencyWithoutSeparator(100.002)).toBe('100.00');
  });
});

describe('toCurrencyWithRetainTwoPoint', () => {
  it('期望返回10,000.45,当传入 value为 10000.45时', () => {
    expect(toCurrencyWithRetainTwoPoint(10000.45)).toBe('10,000.45');
  });

  it('期望返回10,000.00,当传入 value为 10000时', () => {
    expect(toCurrencyWithRetainTwoPoint(10000)).toBe('10,000.00');
  });
});

describe('toFeeWithSymbol', () => {
  it('期望返回10,000.45,当传入 value为+10000.45时', () => {
    expect(toFeeWithSymbol(10000.45)).toBe('+10,000.45');
  });

  it('期望返回-10,000.45,当传入 value为-10000.45时', () => {
    expect(toFeeWithSymbol(-10000.45)).toBe('-10,000.45');
  });
});

describe('遵循四舍六入五成双原则的金额截取', () => {
  it('期望金额返回遵循四舍原则,当进行金额截取时', () => {
    const money = moneyFixed(1.231, 2);

    expect(money).toBe(1.23);
  });

  it('期望金额返回遵循五成双原则(5后有数时，舍5入1)为进1,当进行金额截取时', () => {
    const money = moneyFixed(1.2451, 2);

    expect(money).toBe(1.25);
  });

  it('期望金额返回遵循五成双原则(5前为奇数，舍5入1)为进1,当进行金额截取时', () => {
    const money = moneyFixed(1.235, 2);

    expect(money).toBe(1.24);
  });

  it('期望金额返回遵循五成双原则(5前为偶数，舍5不进)为进1,当进行金额截取时', () => {
    const money = moneyFixed(1.245, 2);

    expect(money).toBe(1.24);
  });

  it('期望金额返回遵循五成双原则(5前为偶数且偶数为0时，舍5不进)为进1,当进行金额截取时', () => {
    const money = moneyFixed(1.205, 2);

    expect(money).toBe(1.2);
  });

  it('期望金额返回遵循六入原则为进1,当进行金额截取时', () => {
    const money = moneyFixed(1.246, 2);

    expect(money).toBe(1.25);
  });
});
