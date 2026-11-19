/**
 * @jest-environment node
 */
// info memoryScopeSettings 测试：bank 稳定派生 / 64 截断加 hash / 注入 token 截断 / 限额配置面
// info 对应验收：同 root 同 id；64 字符截断加 hash；injectionTokenLimit token*4 截断

import {
  computeBankScope,
  limitBankName,
  projectBankSegment,
  resolveMemoryInjectionLimits,
  sanitizeBankName,
  stableStringHashBase36,
  truncateApproxTokens,
} from '../memoryScopeSettings';

describe('bank id 稳定派生', () => {
  it('同 root 同 id（跨进程确定性：纯函数无随机源）', () => {
    const first = projectBankSegment('D:\\work\\demo-app');
    const second = projectBankSegment('D:\\work\\demo-app');
    expect(first).toBe(second);
  });

  it('不同 root 不同 id', () => {
    const a = projectBankSegment('D:\\work\\alpha');
    const b = projectBankSegment('D:\\work\\beta');
    expect(a).not.toBe(b);
  });

  it('id 由「净化目录名-hash36」构成且与目录名前缀一致', () => {
    const segment = projectBankSegment('D:\\work\\demo-app');
    expect(segment.startsWith('demo-app-')).toBe(true);
    const hash = segment.slice('demo-app-'.length);
    // info hash 段为 base36 字符集
    expect(hash).toMatch(/^[0-9a-z]+$/);
  });

  it('稳定哈希同输入同输出、不同输入不同输出', () => {
    expect(stableStringHashBase36('abc')).toBe(stableStringHashBase36('abc'));
    expect(stableStringHashBase36('abc')).not.toBe(stableStringHashBase36('abd'));
  });

  it('非法目录名（全符号）回退 default 前缀', () => {
    const segment = projectBankSegment('D:\\work\\>>>');
    expect(segment.startsWith('default-')).toBe(true);
  });
});

describe('sanitizeBankName / limitBankName', () => {
  it('非法字符折叠为连字符并剥离首尾连字符', () => {
    expect(sanitizeBankName('  my bank!! ')).toBe('my-bank');
    expect(sanitizeBankName('--edge--')).toBe('edge');
  });

  it('空值与纯符号返回 undefined', () => {
    expect(sanitizeBankName(undefined)).toBeUndefined();
    expect(sanitizeBankName('   ')).toBeUndefined();
    expect(sanitizeBankName('***')).toBeUndefined();
  });

  it('64 字符截断加 hash：超长名收窄为「前缀-hash」且确定性', () => {
    const longName = 'x'.repeat(80);
    const limited = limitBankName(longName);
    expect(limited.length).toBeLessThanOrEqual(64);
    expect(limited.startsWith('x')).toBe(true);
    expect(limited).toContain('-');
    expect(limited).toBe(limitBankName(longName));
  });

  it('64 以内名称原样返回', () => {
    expect(limitBankName('short-bank')).toBe('short-bank');
  });
});

describe('computeBankScope 三作用域', () => {
  it('global：写入与召回均为共享 bank', () => {
    const scope = computeBankScope(undefined, 'D:\\work\\app', 'global');
    expect(scope.bank).toBe('default');
    expect(scope.retainBank).toBe('default');
    expect(scope.recallBanks).toEqual(['default']);
  });

  it('per-project：写入与召回均为项目 bank（不含共享 bank）', () => {
    const scope = computeBankScope(undefined, 'D:\\work\\app', 'per-project');
    expect(scope.bank).toBe(scope.retainBank);
    expect(scope.bank).not.toBe('default');
    expect(scope.recallBanks).toEqual([scope.bank]);
  });

  it('per-project-tagged：项目 bank 写入，召回并入共享 bank', () => {
    const scope = computeBankScope(undefined, 'D:\\work\\app', 'per-project-tagged');
    expect(scope.retainBank).toBe(scope.bank);
    expect(scope.recallBanks).toEqual([scope.bank, 'default']);
  });

  it('configured 前缀参与派生：global bank 取净化配置名（大小写保留）', () => {
    const scope = computeBankScope('My Bank', 'D:\\work\\app', 'global');
    expect(scope.bank).toBe('My-Bank');
  });
});

describe('truncateApproxTokens（token*4 折算截断）', () => {
  it('未超限原样返回', () => {
    expect(truncateApproxTokens('hello', 10)).toBe('hello');
  });

  it('超限按 token*4-1 截断并追加省略号（尾空白收拢）', () => {
    const text = 'a'.repeat(40);
    const out = truncateApproxTokens(text, 5);
    // info 5 token → 20 chars 上限，截断保留 19 字符 + 省略号
    expect(out).toBe(`${'a'.repeat(19)}…`);
  });

  it('零/负预算返回省略号占位（不抛错）', () => {
    expect(truncateApproxTokens('abc', 0)).toBe('…');
  });
});

describe('resolveMemoryInjectionLimits（召回/注入限额配置面）', () => {
  it('缺省输入返回蓝本默认组（5000/5000/8/3/4000/4）', () => {
    const limits = resolveMemoryInjectionLimits(undefined);
    expect(limits.summaryInjectionTokenLimit).toBe(5000);
    expect(limits.injectionTokenLimit).toBe(5000);
    expect(limits.recallLimit).toBe(8);
    expect(limits.recallContextTurns).toBe(3);
    expect(limits.recallMaxQueryChars).toBe(4000);
    expect(limits.retainEveryNTurns).toBe(4);
  });

  it('设置快照点分键覆盖默认值', () => {
    const limits = resolveMemoryInjectionLimits({
      'memoryScope.recallLimit': 12,
      'memoryScope.summaryInjectionTokenLimit': 3000,
    });
    expect(limits.recallLimit).toBe(12);
    expect(limits.summaryInjectionTokenLimit).toBe(3000);
    // info 未覆盖项保持默认
    expect(limits.recallContextTurns).toBe(3);
  });

  it('下限保护：非法值回落默认，超小值抬到下限', () => {
    const limits = resolveMemoryInjectionLimits({
      'memoryScope.recallLimit': 0,
      'memoryScope.summaryInjectionTokenLimit': 'bad',
      'memoryScope.recallMaxQueryChars': 10,
    });
    // info 条数下限 1（0 抬到 1，与蓝本 max(1, floor) 语义一致）
    expect(limits.recallLimit).toBe(1);
    // info 非法字符串回落缺省组
    expect(limits.summaryInjectionTokenLimit).toBe(5000);
    // info token/字符类下限 256
    expect(limits.recallMaxQueryChars).toBe(256);
  });
});
