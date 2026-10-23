import { assignIfNotExists } from '../assignIfNotExists';

it('期望保留已有配置,当传入默认值与已存配置时', () => {
  const result = assignIfNotExists(
    { a: 1, b: 2 },
    { a: 9 } as { a: number; b?: number },
  );

  expect(result.a).toBe(9);
  expect(result.b).toBe(2);
});

it('期望补齐缺失配置,当已存配置缺少字段时', () => {
  const result = assignIfNotExists(
    { a: 1, b: 2, c: 3 },
    { a: 9 } as { a: number; b?: number; c?: number },
  );

  expect(result).toEqual({ a: 9, b: 2, c: 3 });
});

it('期望保留已存配置中的额外字段', () => {
  const result = assignIfNotExists(
    { a: 1 },
    { a: 9, extra: 'keep' } as { a: number; extra?: string },
  );

  expect(result.extra).toBe('keep');
});

it('期望忽略默认配置中的空值,当默认值为 undefined 时', () => {
  const result = assignIfNotExists<{ a?: number; b: number }, { a?: number }>(
    { a: undefined, b: 2 },
    { a: 9 },
  );

  expect(result.a).toBe(9);
  expect(result.b).toBe(2);
});
