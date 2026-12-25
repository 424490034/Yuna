/**
 * knowledgeWritebackPromptCore 单测：提示构建、JSON 解析、候选校验与去重键。
 */
import {
  buildExtractionSystemPrompt,
  buildExtractionUserPrompt,
  parseExtractionOutput,
  type ExtractionBaseContext,
} from '../knowledgeWritebackPromptCore';
import {
  makeCandidateDedupeKey,
  validateExtractionCandidate,
  type NormalizedExtractionCandidate,
} from '../knowledgeWritebackValidateCore';

const bases: ExtractionBaseContext[] = [
  {
    baseId: 1,
    name: '项目规范',
    description: '部署与发布约定',
    extractionInstructions: '只收录已确认的长期约定',
    writeMode: 'direct',
    writebackPolicy: 'conservative',
  },
];

// info 构造合法候选原文
function makeRawCandidate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    baseId: 1,
    action: 'create',
    title: 'Docker 部署端口',
    markdown: '生产环境统一监听 3080 端口。',
    reason: '用户明确确认的长期部署约定',
    confidence: 0.9,
    ...overrides,
  };
}

describe('提示构建', () => {
  it('system 提示要求严格 JSON 与拒绝凭据', () => {
    const prompt = buildExtractionSystemPrompt();
    expect(prompt).toContain('strict JSON');
    expect(prompt).toContain('Never store credentials');
    expect(prompt).toContain('candidates');
  });

  it('user 提示包含对话、可写库与关联片段，超长截断', () => {
    const prompt = buildExtractionUserPrompt({
      userText: '生产端口是多少',
      assistantText: '3080',
      bases,
      relatedSnippets: [
        { baseId: 1, itemId: 'i1', itemName: '已有部署文档', snippet: '旧片段'.repeat(300) },
      ],
    });
    expect(prompt).toContain('User message:\n生产端口是多少');
    expect(prompt).toContain('"baseId":1');
    expect(prompt).toContain('只收录已确认的长期约定');
    expect(prompt).toContain('Related existing knowledge snippets');
    expect(prompt).toContain('"itemId":"i1"');
    expect(prompt).not.toContain('旧片段'.repeat(300));
    const longPrompt = buildExtractionUserPrompt({
      userText: 'u'.repeat(40000),
      assistantText: 'a'.repeat(40000),
      bases,
    });
    expect(longPrompt).toContain('…[truncated]');
    expect(longPrompt.length).toBeLessThan(40000);
  });
});

describe('parseExtractionOutput', () => {
  it('解析普通 JSON 与 fenced JSON', () => {
    const plain = parseExtractionOutput('{"candidates":[{"baseId":1}]}');
    expect(plain).toEqual({ ok: true, candidates: [{ baseId: 1 }] });
    const fenced = parseExtractionOutput('```json\n{"candidates":[]}\n```');
    expect(fenced).toEqual({ ok: true, candidates: [] });
  });

  it('非法 JSON、非对象、缺少数组均返回错误', () => {
    expect(parseExtractionOutput('not json').ok).toBe(false);
    expect(parseExtractionOutput('[1,2]').ok).toBe(false);
    expect(parseExtractionOutput('{"candidates":{}}').ok).toBe(false);
    expect(parseExtractionOutput('  ').ok).toBe(false);
  });
});

describe('validateExtractionCandidate', () => {
  it('合法 create 候选通过并归一', () => {
    const result = validateExtractionCandidate(makeRawCandidate(), bases);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.candidate).toMatchObject({
        baseId: 1,
        action: 'create',
        title: 'Docker 部署端口',
        targetItemId: null,
        oldText: null,
      });
    }
  });

  it('baseId 不在可写挂载、非法动作、字段缺失/越界均拒绝', () => {
    const check = (overrides: Record<string, unknown>) => validateExtractionCandidate(makeRawCandidate(overrides), bases);
    expect(check({ baseId: 9 })).toMatchObject({ ok: false });
    expect(check({ action: 'delete' })).toMatchObject({ ok: false });
    expect(check({ markdown: '   ' })).toMatchObject({ ok: false });
    expect(check({ reason: '' })).toMatchObject({ ok: false });
    expect(check({ confidence: 1.2 })).toMatchObject({ ok: false });
    expect(check({ confidence: '0.9' })).toMatchObject({ ok: false });
    expect(check({ title: '' })).toMatchObject({ ok: false });
    expect(check({ title: 'x'.repeat(101) })).toMatchObject({ ok: false });
    expect(validateExtractionCandidate(null, bases).ok).toBe(false);
  });

  it('create/append/revise/conflict 对 targetItemId 与 oldText 的约束', () => {
    const appendNoTarget = validateExtractionCandidate(
      makeRawCandidate({ action: 'append', title: null }),
      bases,
    );
    expect(appendNoTarget).toMatchObject({ ok: false });
    const appendOk = validateExtractionCandidate(
      makeRawCandidate({ action: 'append', title: null, targetItemId: 'i1' }),
      bases,
    );
    expect(appendOk.ok).toBe(true);
    const reviseNoOld = validateExtractionCandidate(
      makeRawCandidate({ action: 'revise', title: null, targetItemId: 'i1' }),
      bases,
    );
    expect(reviseNoOld).toMatchObject({ ok: false });
    const reviseOk = validateExtractionCandidate(
      makeRawCandidate({
        action: 'revise',
        title: null,
        targetItemId: 'i1',
        oldText: '旧端口 3000',
        markdown: '新端口 3080',
      }),
      bases,
    );
    expect(reviseOk.ok).toBe(true);
    if (reviseOk.ok) {
      expect(reviseOk.candidate.oldText).toBe('旧端口 3000');
    }
  });

  it('敏感内容拒绝写入', () => {
    const result = validateExtractionCandidate(
      makeRawCandidate({ markdown: '配置 api_key = "abcdefghijklmnop"' }),
      bases,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain('敏感内容');
    }
  });
});

describe('makeCandidateDedupeKey', () => {
  const base: NormalizedExtractionCandidate = {
    baseId: 1,
    action: 'create',
    targetItemId: null,
    title: '标题',
    markdown: '正文',
    oldText: null,
    reason: '理由',
    confidence: 0.8,
  };

  it('同内容稳定同键，任一字段变化键不同', () => {
    expect(makeCandidateDedupeKey(base)).toHaveLength(64);
    expect(makeCandidateDedupeKey({ ...base, markdown: ' 正文 ' })).toBe(makeCandidateDedupeKey(base));
    expect(makeCandidateDedupeKey({ ...base, title: '标题2' })).not.toBe(makeCandidateDedupeKey(base));
    expect(makeCandidateDedupeKey({ ...base, baseId: 2 })).not.toBe(makeCandidateDedupeKey(base));
  });
});
