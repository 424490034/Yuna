// info cssCompressor 纯函数单测（对齐 VS Code cssHelpers 的表达式与脱敏注释）
// info 覆盖：box 简写 1-4 值合并矩阵、全默认值丢弃、background 折叠、border 统一合并、
// info 逗号列表括号嵌套安全分割、var(--x) 收集、UA 来源值标注、可继承属性过滤。

import {
  compressCssText,
  mergeBoxShorthand,
  collectCssVariables,
  markUserAgentValues,
  splitCommaList,
  filterInheritableDeclarations,
} from './cssCompressor';

// info —— splitCommaList：括号嵌套安全分割 ——

describe('splitCommaList', () => {
  test('rejects empty trailing item when input ends with comma', () => {
    expect(splitCommaList('a,')).toEqual(['a']);
  });

  test('splits plain comma list and trims spaces', () => {
    expect(splitCommaList('a, b , c')).toEqual(['a', 'b', 'c']);
  });

  test('keeps parenthesized group intact (nested commas)', () => {
    expect(splitCommaList('translate(10px, 5px), opacity')).toEqual([
      'translate(10px, 5px)',
      'opacity',
    ]);
  });
});

// info —— mergeBoxShorthand：1-4 值合并矩阵 ——

describe('mergeBoxShorthand', () => {
  test('collapses four equal sides to one value', () => {
    expect(mergeBoxShorthand('margin', ['10px', '10px', '10px', '10px'])).toBe('margin: 10px;');
  });

  test('collapses vertical/horizontal equal pairs to two values', () => {
    expect(mergeBoxShorthand('margin', ['10px', '20px', '10px', '20px'])).toBe('margin: 10px 20px;');
  });

  test('collapses right/left equal to three values', () => {
    expect(mergeBoxShorthand('padding', ['10px', '20px', '30px', '20px'])).toBe(
      'padding: 10px 20px 30px;',
    );
  });

  test('keeps four distinct sides as-is', () => {
    expect(mergeBoxShorthand('border-radius', ['1px', '2px', '3px', '4px'])).toBe(
      'border-radius: 1px 2px 3px 4px;',
    );
  });
});

// info —— compressCssText：box 合并 + 默认值丢弃 + background 折叠 ——

describe('compressCssText', () => {
  test('merges box shorthand and drops all-zero default', () => {
    expect(compressCssText('margin: 10px 10px 10px 10px;')).toBe('margin: 10px;');
    expect(compressCssText('margin: 0 0 0 0; padding: 0;')).toBe('');
  });

  test('collapses single background-color to shorthand', () => {
    expect(compressCssText('background-color: #fff;')).toBe('background: #fff;');
  });

  test('collapses uniform border to one declaration', () => {
    expect(
      compressCssText('border-top-width: 1px; border-right-width: 1px; border-bottom-width: 1px; border-left-width: 1px;'),
    ).toBe('border-width: 1px;');
  });

  test('preserves transition comma list with nested parentheses', () => {
    expect(compressCssText('transition: translate(10px, 5px) 0.3s ease')).toBe(
      'transition: translate(10px, 5px) 0.3s ease;',
    );
  });
});

// info —— collectCssVariables：var(--x) 收集（去重） ——

describe('collectCssVariables', () => {
  test('collects referenced variables preserving order and deduplicates', () => {
    expect(collectCssVariables('color: var(--primary); border: 1px solid var(--primary)')).toEqual([
      '--primary',
    ]);
  });

  test('collects multiple distinct variables', () => {
    expect(collectCssVariables('var(--a) var(--b) var(--b)')).toEqual(['--a', '--b']);
  });
});

// info —— markUserAgentValues：UA 来源值标注 ——

describe('markUserAgentValues', () => {
  test('appends UA marker to each declaration value', () => {
    expect(markUserAgentValues('margin: 8px; color: buttontext')).toBe(
      'margin: 8px /*UA*/; color: buttontext /*UA*/;',
    );
  });
});

// info —— filterInheritableDeclarations：可继承属性过滤 ——

describe('filterInheritableDeclarations', () => {
  test('keeps only inheritable properties', () => {
    expect(filterInheritableDeclarations('font-family: serif; color: red; display: block;')).toBe(
      'font-family: serif; color: red;',
    );
  });

  test('returns undefined when nothing is inheritable', () => {
    expect(filterInheritableDeclarations('display: block;')).toBeUndefined();
  });
});