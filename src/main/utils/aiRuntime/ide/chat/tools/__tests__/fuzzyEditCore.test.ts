import { resolveFuzzyLadderMatch } from '../editIntegration';
import {
  applyFuzzyReplaceRegions,
  formatOccurrenceErrorMessage,
  resolveFuzzyEdit,
} from '../fuzzyEditCore';

/** 单窗口高置信场景：old 与文件差一个内空格（非精确子串），其余窗口相似度低 */
const singleHitFile = [
  'const alpha = computeDelta(value); // one',
  'const beta = 2;',
  '',
].join('\n');
const singleHitOld = 'const alpha = computeDelta(value);  // one';

/** 双窗口同分场景：两行与 old 差距相同 → 两个过阈候选互不压倒 */
const twinHitFile = [
  'const alpha = computeDelta(value); // one',
  'const alpha = computeDelta(value); // one',
  '',
].join('\n');

describe('resolveFuzzyEdit 阈值阶梯接线', () => {
  it('单窗口高置信命中返回 replace 并带阶梯策略标签', () => {
    const result = resolveFuzzyEdit({
      fileText: singleHitFile,
      oldString: singleHitOld,
      newString: 'const alpha = computeDelta(value); // CHANGED',
      replaceAll: false,
      path: 'src/a.ts',
    });
    expect(result.kind).toBe('replace');
    if (result.kind !== 'replace') return;
    expect(result.strategy).toBe('fuzzy-0.95');
    expect(result.matchedOld).toBe('const alpha = computeDelta(value); // one');
    expect(result.matchedNew).toBe('const alpha = computeDelta(value); // CHANGED');
  });

  it('双窗口同分且非主导时返回 ambiguous 并给出多命中指引', () => {
    const result = resolveFuzzyEdit({
      fileText: twinHitFile,
      oldString: singleHitOld,
      newString: 'x',
      replaceAll: false,
      path: 'src/a.ts',
    });
    expect(result.kind).toBe('ambiguous');
    if (result.kind !== 'ambiguous') return;
    expect(result.message).toContain('error:');
    expect(result.message).toContain('2 high-confidence fuzzy matches');
    expect(result.message).toContain('src/a.ts');
    expect(result.message).toContain('Provide more context');
  });

  it('完全落空时返回 not_found 并附 closest 相似度/行号/首差异对', () => {
    const result = resolveFuzzyEdit({
      fileText: 'const alpha = computeDelta(value); // one\n',
      oldString: 'omega theta unrelated(context); totally',
      newString: 'y',
      replaceAll: false,
      path: 'src/b.ts',
    });
    expect(result.kind).toBe('not_found');
    if (result.kind !== 'not_found') return;
    expect(result.message).toContain('error: old_string not found in src/b.ts');
    expect(result.message).toContain('closest match (');
    expect(result.message).toContain('% similar) at line 1');
    expect(result.message).toContain('  - omega theta unrelated(context); totally');
    expect(result.message).toContain('  + const alpha = computeDelta(value); // one');
    expect(result.message).toContain('below the similarity threshold');
  });

  it('replace_all 零精确命中时收集模糊区间并整段回放', () => {
    const file = [
      'function main() {',
      '    return computeValue(alpha); // trailing',
      '}',
      '',
    ].join('\n');
    const result = resolveFuzzyEdit({
      fileText: file,
      oldString: 'return computeValue(alpha);  // trailing',
      newString: 'return computeValue(beta);  // trailing',
      replaceAll: true,
      path: 'src/c.ts',
    });
    expect(result.kind).toBe('replace_all');
    if (result.kind !== 'replace_all') return;
    expect(result.regions).toHaveLength(1);
    // info 区间文本为命中的文件窗口原文，new_string 原样替换（不做缩进重排）
    const applied = applyFuzzyReplaceRegions(file, result.regions);
    expect(applied).toContain('return computeValue(beta);  // trailing');
    expect(applied).toContain('function main() {');
  });

  it('replace_all 多轮落空且零区间时回传 not_found', () => {
    const result = resolveFuzzyEdit({
      fileText: 'hello world\n',
      oldString: 'nothing resembles this at all',
      newString: 'z',
      replaceAll: true,
      path: 'src/d.ts',
    });
    expect(result.kind).toBe('not_found');
    if (result.kind !== 'not_found') return;
    expect(result.message).toContain('error: old_string not found in src/d.ts');
  });
});

describe('resolveFuzzyLadderMatch 区间排除与 closest 追踪', () => {
  it('match 返回字符区间且排除该区间后不再命中', () => {
    const first = resolveFuzzyLadderMatch(singleHitFile, singleHitOld, 'new');
    expect(first.kind).toBe('match');
    if (first.kind !== 'match') return;
    expect(singleHitFile.slice(first.start, first.end)).toBe(
      'const alpha = computeDelta(value); // one',
    );
    const second = resolveFuzzyLadderMatch(singleHitFile, singleHitOld, 'new', {
      excluded: [{ start: first.start, end: first.end }],
    });
    expect(second.kind).toBe('none');
  });

  it('未命中时 none 携带最优窗口 closest 信息', () => {
    const outcome = resolveFuzzyLadderMatch(
      'const alpha = computeDelta(value); // one\n',
      'omega theta unrelated(context); totally',
      'y',
    );
    expect(outcome.kind).toBe('none');
    if (outcome.kind !== 'none') return;
    expect(outcome.closest).toBeDefined();
    if (!outcome.closest) return;
    expect(outcome.closest.startLine).toBeGreaterThanOrEqual(1);
    expect(outcome.closest.confidence).toBeGreaterThan(0);
    expect(outcome.closest.confidence).toBeLessThan(0.92);
  });
});

describe('applyFuzzyReplaceRegions 区间应用', () => {
  it('按倒序区间拼接，互不重叠的多区间一次成形', () => {
    const text = 'AAA BBB CCC';
    const applied = applyFuzzyReplaceRegions(text, [
      { start: 8, end: 11, text: 'YYY' },
      { start: 0, end: 3, text: 'XXX' },
    ]);
    expect(applied).toBe('XXX BBB YYY');
  });
});

describe('formatOccurrenceErrorMessage 多处命中预览', () => {
  it('列出前 5 处行号预览并附去歧义指引', () => {
    const fileText = [
      'one needle here',
      'middle line',
      'needle again here',
      'more padding',
      'last needle!',
      'after',
      '',
    ].join('\n');
    const message = formatOccurrenceErrorMessage({
      path: 'src/e.ts',
      fileText,
      matchedOld: 'needle',
      occurrences: 3,
    });
    expect(message).toContain('error: old_string appears 3 times in src/e.ts');
    expect(message).toContain('showing first 3 of 3');
    expect(message).toContain('1 | one needle here');
    expect(message).toContain('3 | needle again here');
    expect(message).toContain('5 | last needle!');
    expect(message).toContain('Add more context');
    expect(message).toContain('replace_all=true');
  });

  it('超过 5 处时只展示前 5 处', () => {
    // info needle 行间隔 11（> 上下文半径 5），第 6 处命中不会出现在前 5 处的预览块中
    const fileText = Array.from({ length: 78 }, (_, i) =>
      i % 11 === 0 ? `line ${i} needle` : `filler ${i}`,
    ).join('\n');
    const message = formatOccurrenceErrorMessage({
      path: 'src/f.ts',
      fileText,
      matchedOld: 'needle',
      occurrences: 8,
    });
    expect(message).toContain('showing first 5 of 8');
    expect(message).not.toContain('56 | line 55 needle');
    expect(message).toContain('45 | line 44 needle');
  });
});
