/**
 * 异步分片 JSON 序列化测试：输出与 JSON.stringify 等价，并在分片边界主动让出事件循环。
 */
import { stringifyJsonAsync } from '../stringifyJsonAsync';

describe('stringifyJsonAsync', () => {
  it('嵌套对象/数组/转义字符与 JSON.stringify 输出一致', async () => {
    const value = {
      v: 1,
      savedAt: 123,
      payload: {
        list: [1, 'a"b\\c\n', { ok: true, nil: null }, undefined, ['嵌套']],
        skip: undefined,
        text: '中文😀',
      },
    };
    const expected = JSON.stringify(value);
    const actual = await stringifyJsonAsync(value);
    expect(actual).toBe(expected);
  });

  it('大载荷分片序列化多次让出事件循环', async () => {
    const list = Array.from({ length: 500 }, (_, i) => ({ id: i, text: `item-${i}` }));
    let deferCount = 0;
    const actual = await stringifyJsonAsync(
      { list },
      {
        chunkCharLimit: 200,
        defer: async () => {
          deferCount += 1;
        },
      },
    );
    expect(actual).toBe(JSON.stringify({ list }));
    expect(deferCount).toBeGreaterThan(1);
  });

  it('顶层 undefined 与特殊值等价于 JSON.stringify 语义', async () => {
    expect(await stringifyJsonAsync(undefined)).toBe(JSON.stringify(undefined));
    expect(await stringifyJsonAsync(null)).toBe('null');
    expect(await stringifyJsonAsync('x')).toBe('"x"');
  });
});
