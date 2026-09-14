/**
 * teamNarrativeCore.test — 团队叙述文本清洗纯核心测试
 */

import {
  stripFencedBlocks,
  stripDetailsBlocks,
  stripTrailingRawJson,
  extractNarrative,
  normalizeAgentSummary,
} from './teamNarrativeCore';

describe('stripFencedBlocks', () => {
  it('剥离成对围栏块，保留围栏外叙述', () => {
    const raw = '前置说明\n```json\n{"a":1}\n```\n后置结论';
    expect(stripFencedBlocks(raw)).toBe('前置说明\n\n后置结论');
  });

  it('剥离未闭合的流式围栏残余', () => {
    expect(stripFencedBlocks('结论先行\n```js\nconst a = 1;')).toBe('结论先行');
  });
});

describe('stripDetailsBlocks', () => {
  it('剥离 details 折叠块（大小写不敏感）', () => {
    const raw = 'A\n<details><summary>s</summary>hidden</details>\nB';
    expect(stripDetailsBlocks(raw)).toBe('A\n\nB');
  });
});

describe('stripTrailingRawJson', () => {
  it('剥离首行之后的裸 JSON 段', () => {
    expect(stripTrailingRawJson('叙述\n{"mode":"plan"}')).toBe('叙述');
  });

  it('首行即 JSON 时不剥离', () => {
    expect(stripTrailingRawJson('{"a":1}')).toBe('{"a":1}');
  });
});

describe('extractNarrative', () => {
  it('三级剥离组合生效并收敛空行', () => {
    const raw = '总结\n\n\n```txt\nnoise\n```\n<details>x</details>\n{"tail":1}';
    const out = extractNarrative(raw);
    expect(out).toBe('总结');
    expect(out).not.toContain('noise');
  });

  it('纯围栏代码块回退原文不误杀', () => {
    const raw = '```\nconst a = 1;\n```';
    expect(extractNarrative(raw)).toBe(raw);
  });

  it('空输入返回空串', () => {
    expect(extractNarrative('   ')).toBe('');
  });
});

describe('normalizeAgentSummary', () => {
  it('提取成功返回叙述，失败回退累积原文', () => {
    expect(normalizeAgentSummary('结论\n```x\ny\n```', '累积')).toBe('结论');
    expect(normalizeAgentSummary('   ', '累积')).toBe('累积');
  });
});
