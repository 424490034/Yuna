// info 模糊编辑预筛：1k/10k 行文件按唯一 token/首行锚点缩小候选窗口，预筛失效时回退保召回
import { fuzzyPrefilterStarts, resolveFuzzyLadderMatch } from '../editIntegration';
import { resolveFuzzyEdit } from '../fuzzyEditCore';

/** 构造指定行数的文件，targetLine 行写入唯一目标行 */
function buildFile(lines: number, targetLine: number): { file: string; old: string } {
  const rows = Array.from({ length: lines }, (_, index) => `const filler${index} = ${index};`);
  rows[targetLine - 1] = 'const uniqueTarget = computeDelta(value); // marker';
  return {
    file: rows.join('\n'),
    old: 'const uniqueTarget =  computeDelta(value); // marker',
  };
}

describe('fuzzyPrefilterStarts 锚点预筛', () => {
  it('1k/10k 行文件用唯一 token 收敛到极少候选窗口', () => {
    for (const lines of [1_000, 10_000]) {
      const { file, old } = buildFile(lines, Math.floor(lines * 0.8));
      const starts = fuzzyPrefilterStarts(file, old);
      expect(starts).not.toBeNull();
      if (starts === null) return;
      expect(starts.length).toBeLessThanOrEqual(2);
      expect(starts).toContain(Math.floor(lines * 0.8) - 1);
    }
  });

  it('泛 token（出现次数超上限）返回 null，交由全窗口扫描', () => {
    const rows = Array.from({ length: 1_000 }, (_, index) => `const value = ${index};`);
    const file = rows.join('\n');
    const starts = fuzzyPrefilterStarts(file, 'const value  =  999;');
    expect(starts).toBeNull();
  });
});

describe('resolveFuzzyEdit 预筛路径回归', () => {
  it('10k 行文件唯一命中仍按阶梯替换', () => {
    const { file, old } = buildFile(10_000, 9_000);
    const result = resolveFuzzyEdit({
      fileText: file,
      oldString: old,
      newString: 'const uniqueTarget = computeDelta(value); // changed',
      replaceAll: false,
      path: 'src/large.ts',
    });
    expect(result.kind).toBe('replace');
  });

  it('低于预筛行数下限的文件走全窗口扫描仍可命中（召回不回退）', () => {
    const rows = Array.from({ length: 250 }, (_, index) => `const filler${index} = ${index};`);
    rows[200] = 'const uniqueTarget = computeDelta(value); // marker';
    const outcome = resolveFuzzyLadderMatch(
      rows.join('\n'),
      'const uniqueTarget =  computeDelta(value); // marker',
      'const uniqueTarget = computeDelta(value); // changed',
    );
    expect(outcome.kind).toBe('match');
  });
});
