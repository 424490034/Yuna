/**
 * commitTwoStageCore 测试 — 分类提示词/解析与摘要提示词/解析
 */
import {
  buildClassificationPrompt,
  buildSummaryPrompt,
  parseClassificationResponse,
  parseSummaryResponse,
  COMMIT_SUMMARY_MAX_CHARS,
} from '../commitTwoStageCore';

describe('buildClassificationPrompt', () => {
  it('包含类型指南、scope 候选与证据', () => {
    const prompt = buildClassificationPrompt({
      evidence: 'diff body',
      statText: '- src/a.ts (+1/-0)',
      scopeCandidates: ['git'],
    });
    expect(prompt).toContain('feat');
    expect(prompt).toContain('git');
    expect(prompt).toContain('diff body');
    expect(prompt).toContain('type: <one of seven>');
  });
});

describe('parseClassificationResponse', () => {
  it('解析 type/scope/details', () => {
    const text = [
      'type: feat',
      'scope: git',
      'details:',
      '- 新增生成流水线',
      '- 补齐兜底',
    ].join('\n');
    expect(parseClassificationResponse(text)).toEqual({
      type: 'feat',
      scope: 'git',
      details: ['新增生成流水线', '补齐兜底'],
    });
  });

  it('scope 为 none 时省略', () => {
    const text = ['type: fix', 'scope: none', 'details:', '- 修复超时'].join('\n');
    expect(parseClassificationResponse(text)).toEqual({
      type: 'fix',
      details: ['修复超时'],
    });
  });

  it('无 type 行但含提交行时回退解析', () => {
    const result = parseClassificationResponse('refactor(diff): 拆分大 diff 分块');
    expect(result?.type).toBe('refactor');
    expect(result?.scope).toBe('diff');
    expect(result?.details).toEqual(['拆分大 diff 分块']);
  });

  it('完全无法解析返回 null', () => {
    expect(parseClassificationResponse('没有有效内容')).toBeNull();
  });
});

describe('buildSummaryPrompt', () => {
  it('包含元信息、明细与输出格式', () => {
    const prompt = buildSummaryPrompt({
      type: 'feat',
      scope: 'git',
      details: ['新增分块 map'],
      statText: '- src/a.ts (+1/-0)',
      evidence: 'diff body',
    });
    expect(prompt).toContain('commit_type: feat');
    expect(prompt).toContain('expected_prefix_context: feat(git):');
    expect(prompt).toContain('- 新增分块 map');
    expect(prompt).toContain('<summary>');
  });

  it('明细为空时给出归纳提示', () => {
    const prompt = buildSummaryPrompt({
      type: 'fix',
      details: [],
      statText: '(no file stat available)',
      evidence: 'evidence',
    });
    expect(prompt).toContain('无明细');
  });
});

describe('parseSummaryResponse', () => {
  it('提取 <summary> 标签内容', () => {
    expect(parseSummaryResponse('前缀\n<summary>新增两段式生成流水线</summary>')).toBe(
      '新增两段式生成流水线',
    );
  });

  it('无标签时回退整行并剥离类型前缀', () => {
    expect(parseSummaryResponse('feat(git): 新增分块 map 生成')).toBe('新增分块 map 生成');
  });

  it('去除引号与结尾标点', () => {
    expect(parseSummaryResponse('<summary>“补齐校验”</summary>')).toBe('补齐校验');
  });

  it('超长摘要按字符上限裁剪', () => {
    const long = '新'.repeat(COMMIT_SUMMARY_MAX_CHARS + 10);
    const parsed = parseSummaryResponse(`<summary>${long}</summary>`);
    expect(Array.from(parsed ?? '').length).toBe(COMMIT_SUMMARY_MAX_CHARS);
  });

  it('无有效内容返回 null', () => {
    expect(parseSummaryResponse('   ')).toBeNull();
  });
});
