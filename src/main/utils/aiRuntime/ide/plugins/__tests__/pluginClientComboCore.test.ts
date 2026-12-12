/**
 * @jest-environment node
 */
/**
 * pluginClientComboCore 用例：组合脚本拼装、内容寻址 rev、trailer 剥除。
 */
import { computeComboRev, composeComboScript } from '../pluginClientComboCore';

describe('computeComboRev', () => {
  it('按序各入口 rev 再哈希，输出 12 位 hex（官方 comboRevision 口径）', () => {
    const rev = computeComboRev([
      ['a', 'aaaaaaaaaaaaaaaa'],
      ['b', 'bbbbbbbbbbbbbbbb'],
    ]);
    expect(rev).toMatch(/^[0-9a-f]{12}$/);
  });

  it('顺序敏感：换序得到不同 rev', () => {
    const a = computeComboRev([
      ['a', '1'],
      ['b', '2'],
    ]);
    const b = computeComboRev([
      ['b', '2'],
      ['a', '1'],
    ]);
    expect(a).not.toBe(b);
  });

  it('缺 rev 入口记空串占位，保持位置敏感性', () => {
    const withMissing = computeComboRev([
      ['a', undefined],
      ['b', '2'],
    ]);
    const moved = computeComboRev([
      ['x', undefined],
      ['b', '2'],
    ]);
    expect(withMissing).not.toBe(moved);
  });

  it('全部入口无 rev 时返回 undefined（组合不可寻址）', () => {
    expect(computeComboRev([['a', undefined]])).toBeUndefined();
  });
});

describe('composeComboScript', () => {
  it('按序拼装多入口，节头标注 sourceURL 与 rev', () => {
    const result = composeComboScript(
      [
        { id: 'pkg-a', absolutePath: '/a/client.js', rev: 'aaaaaaaaaaaa' },
        { id: 'pkg-b', absolutePath: '/b/client.js' },
      ],
      (p) => (p === '/a/client.js' ? 'A();' : 'B();'),
    );
    expect(result.entries).toEqual(['pkg-a', 'pkg-b']);
    expect(result.script).toContain('//# sourceURL=pkg-a@aaaaaaaaaaaa');
    expect(result.script).toContain('A();');
    expect(result.script).toContain('//# sourceURL=pkg-b');
    expect(result.script).toContain('B();');
    // info A 段在 B 段之前（按序）
    expect(result.script.indexOf('A();')).toBeLessThan(result.script.indexOf('B();'));
  });

  it('剥除 bundle 尾部 sourceMappingURL/sourceURL trailer（官方 prepareSource）', () => {
    const result = composeComboScript(
      [{ id: 'pkg', absolutePath: '/p/client.js' }],
      () => 'body();\n//# sourceMappingURL=client.js.map',
    );
    expect(result.script).not.toContain('sourceMappingURL=client.js.map');
    const withSourceUrl = composeComboScript(
      [{ id: 'pkg2', absolutePath: '/p2/client.js' }],
      () => 'body();\n//# sourceURL=client.js',
    );
    expect(withSourceUrl.script).not.toContain('sourceURL=client.js\n');
  });

  it('空资源清单抛 combo-empty', () => {
    expect(() => composeComboScript([], () => '')).toThrow('combo-empty');
  });

  it('任一入口读取失败整体抛错（全有全无语义）', () => {
    expect(() =>
      composeComboScript(
        [
          { id: 'a', absolutePath: '/ok.js' },
          { id: 'b', absolutePath: '/bad.js' },
        ],
        (p) => {
          if (p === '/bad.js') {
            throw new Error('ENOENT');
          }
          return 'x();';
        },
      ),
    ).toThrow('ENOENT');
  });
});
