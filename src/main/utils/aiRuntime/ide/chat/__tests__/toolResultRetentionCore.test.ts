// info toolResultRetentionCore 单测：JSON 骨架、表格行列采样与二进制摘要保留策略
import { JSON_PARSE_MAX_CHARS, buildStructuredRetention } from '../toolResultRetentionCore';

describe('buildStructuredRetention — JSON', () => {
  it('输出顶层键与数组长度骨架，并保留小体积值', () => {
    const payload = JSON.stringify({
      name: 'demo',
      count: 3,
      items: [1, 2, 3, 4, 5],
    });
    const result = buildStructuredRetention({ kind: 'structured-json', text: payload });
    expect(result).not.toBeNull();
    expect(result!.body).toContain('"name"');
    expect(result!.body).toContain('demo');
    expect(result!.body).toContain('"count"');
    expect(result!.body).toContain('3');
    expect(result!.body).toContain('5 items');
  });

  it('深层层级有上限，避免递归失控', () => {
    let nested: unknown = 'leaf';
    for (let index = 0; index < 30; index += 1) {
      nested = { child: nested };
    }
    const result = buildStructuredRetention({ kind: 'structured-json', text: JSON.stringify(nested) });
    expect(result).not.toBeNull();
    expect(result!.body.length).toBeLessThan(8_000);
  });

  it('超出解析上限时返回 null，交由调用方回退', () => {
    const huge = `{"a":"${'x'.repeat(JSON_PARSE_MAX_CHARS)}"}`;
    expect(buildStructuredRetention({ kind: 'structured-json', text: huge })).toBeNull();
  });

  it('非法 JSON 返回 null', () => {
    expect(buildStructuredRetention({ kind: 'structured-json', text: '{broken' })).toBeNull();
  });
});

describe('buildStructuredRetention — 表格', () => {
  it('保留表头、头部行与尾部行，并标注省略行数', () => {
    const rows = ['id\tname\tstatus'];
    for (let index = 0; index < 200; index += 1) {
      rows.push(`${index}\titem-${index}\tok`);
    }
    const result = buildStructuredRetention({ kind: 'structured-table', text: rows.join('\n') });
    expect(result).not.toBeNull();
    expect(result!.body).toContain('id\tname\tstatus');
    expect(result!.body).toContain('item-0');
    expect(result!.body).toContain('item-199');
    expect(result!.body).toContain('rows omitted');
    expect(result!.omittedRows).toBeGreaterThan(0);
  });

  it('单行过长时截断并附省略量与行号', () => {
    const rows = ['id\tpayload'];
    for (let index = 0; index < 100; index += 1) {
      rows.push(`${index}\t${'x'.repeat(1_000)}`);
    }
    const result = buildStructuredRetention({ kind: 'structured-table', text: rows.join('\n') });
    expect(result).not.toBeNull();
    expect(result!.body).toContain('chars: line 2]');
    expect(result!.body.length).toBeLessThan(10_000);
  });
});

describe('buildStructuredRetention — 二进制摘要', () => {
  it('用占位标记替换 base64 载荷并保留摘要行', () => {
    const payload = 'A'.repeat(200);
    const text = ['Binary file matches: assets/logo.png', payload, payload].join('\n');
    const result = buildStructuredRetention({ kind: 'structured-binary', text });
    expect(result).not.toBeNull();
    expect(result!.body).toContain('Binary file matches');
    expect(result!.body).toContain('binary data omitted');
    expect(result!.body).not.toContain(payload);
  });

  it('纯 base64 大结果只输出摘要占位，不复制原文', () => {
    const text = 'A'.repeat(200_000);
    const result = buildStructuredRetention({ kind: 'structured-binary', text });
    expect(result).not.toBeNull();
    expect(result!.body).toContain('binary payload');
    expect(result!.body.length).toBeLessThan(1_000);
  });
});
