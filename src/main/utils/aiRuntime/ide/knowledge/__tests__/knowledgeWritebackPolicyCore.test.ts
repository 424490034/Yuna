/**
 * knowledgeWritebackPolicyCore 单测：路由/策略/敏感拒绝/正文变换/重试/结果摘要。
 */
import {
  applyAppendContent,
  applyReviseContent,
  computeContentHash,
  computeNextRetryDelayMs,
  containsSensitiveContent,
  decideCandidateDisposition,
  isMarkdownAlreadyPresent,
  isUniqueAnchor,
  resolveEffectiveWritebackPolicy,
  resolveExtractionRoute,
  summarizeWritebackResult,
  WRITEBACK_BACKOFF_MS,
  WRITEBACK_MAX_ATTEMPTS,
} from '../knowledgeWritebackPolicyCore';

describe('resolveEffectiveWritebackPolicy 与 resolveExtractionRoute', () => {
  it('库级策略优先，其次全局，兜底 conservative', () => {
    expect(resolveEffectiveWritebackPolicy('proactive', 'conservative')).toBe('proactive');
    expect(resolveEffectiveWritebackPolicy(undefined, 'proactive')).toBe('proactive');
    expect(resolveEffectiveWritebackPolicy(undefined, undefined)).toBe('conservative');
  });

  it('base-first 下成对专用模型优先，否则会话模型；session-only 一律会话模型', () => {
    const sessionRoute = { provider: 'p-session', modelId: 'm-session' };
    expect(
      resolveExtractionRoute({
        mode: 'base-first',
        sessionRoute,
        baseWritebackProvider: 'p-base',
        baseWritebackModel: 'm-base',
      }),
    ).toEqual({ provider: 'p-base', modelId: 'm-base' });
    expect(
      resolveExtractionRoute({
        mode: 'base-first',
        sessionRoute,
        baseWritebackProvider: 'p-base',
      }),
    ).toEqual(sessionRoute);
    expect(
      resolveExtractionRoute({
        mode: 'session-only',
        sessionRoute,
        baseWritebackProvider: 'p-base',
        baseWritebackModel: 'm-base',
      }),
    ).toEqual(sessionRoute);
  });
});

describe('containsSensitiveContent 与内容哈希', () => {
  it('明显凭据/私钥被拒绝，普通正文放行', () => {
    expect(containsSensitiveContent('api_key = "abcdefghijklmno"')).toBe(true);
    expect(containsSensitiveContent('Authorization: Bearer abcdefghijklmnopqrstuvwx')).toBe(true);
    expect(containsSensitiveContent('-----BEGIN RSA PRIVATE KEY-----')).toBe(true);
    expect(containsSensitiveContent('sk-1234567890abcdef1234')).toBe(true);
    expect(containsSensitiveContent('生产环境统一监听 3080 端口。')).toBe(false);
  });

  it('哈希稳定且不同内容不同', () => {
    expect(computeContentHash('正文')).toBe(computeContentHash('正文'));
    expect(computeContentHash('正文')).not.toBe(computeContentHash('正文2'));
  });
});

describe('正文纯变换', () => {
  it('去空白后判断内容块是否已存在', () => {
    expect(isMarkdownAlreadyPresent('## 端口\n\n3080', '##  端口\n3080')).toBe(true);
    expect(isMarkdownAlreadyPresent('## 端口', '## 端口\n3080')).toBe(false);
    expect(isMarkdownAlreadyPresent('任意', '   ')).toBe(true);
  });

  it('唯一锚点判定：缺失/多次出现均失败', () => {
    expect(isUniqueAnchor('a\nb\nc', 'b')).toBe(true);
    expect(isUniqueAnchor('a\nb\nc', 'x')).toBe(false);
    expect(isUniqueAnchor('a\nb\nb', 'b')).toBe(false);
    expect(isUniqueAnchor('a', '')).toBe(false);
  });

  it('追加保留原文；空正文直接返回新内容', () => {
    expect(applyAppendContent('', '新内容')).toBe('新内容');
    expect(applyAppendContent('原文\n', '新内容')).toBe('原文\n\n新内容');
  });

  it('修订成功替换唯一锚点，失配返回原因', () => {
    expect(applyReviseContent('端口=3000，其余不变', '3000', '3080')).toEqual({
      ok: true,
      content: '端口=3080，其余不变',
    });
    const failed = applyReviseContent('3000 和 3000', '3000', '3080');
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.reason).toContain('锚点已失效');
    }
  });
});

describe('策略处置与重试退避', () => {
  it('none 跳过；conflict/audit 进候选；direct 按置信度门槛', () => {
    expect(decideCandidateDisposition({ writeMode: 'none', policy: 'proactive', confidence: 1, action: 'create' })).toBe('skip');
    expect(decideCandidateDisposition({ writeMode: 'direct', policy: 'conservative', confidence: 1, action: 'conflict' })).toBe('candidate');
    expect(decideCandidateDisposition({ writeMode: 'audit', policy: 'proactive', confidence: 1, action: 'create' })).toBe('candidate');
    expect(decideCandidateDisposition({ writeMode: 'direct', policy: 'conservative', confidence: 0.86, action: 'create' })).toBe('direct');
    expect(decideCandidateDisposition({ writeMode: 'direct', policy: 'conservative', confidence: 0.84, action: 'create' })).toBe('candidate');
    expect(decideCandidateDisposition({ writeMode: 'direct', policy: 'proactive', confidence: 0.72, action: 'append' })).toBe('direct');
    expect(decideCandidateDisposition({ writeMode: 'direct', policy: 'proactive', confidence: Number.NaN, action: 'append' })).toBe('candidate');
  });

  it('失败退避 5/15/60/180 秒，达到最大尝试次数返回 null', () => {
    expect(computeNextRetryDelayMs(1)).toBe(WRITEBACK_BACKOFF_MS[0]);
    expect(computeNextRetryDelayMs(2)).toBe(WRITEBACK_BACKOFF_MS[1]);
    expect(computeNextRetryDelayMs(3)).toBe(WRITEBACK_BACKOFF_MS[2]);
    expect(computeNextRetryDelayMs(4)).toBe(WRITEBACK_BACKOFF_MS[3]);
    expect(computeNextRetryDelayMs(WRITEBACK_MAX_ATTEMPTS)).toBeNull();
    expect(computeNextRetryDelayMs(9)).toBeNull();
  });

  it('结果摘要累加计数', () => {
    const summary = summarizeWritebackResult([
      { baseId: 1, baseName: 'A', written: 2, pending: 1, skipped: 0, rejectedSensitive: 0 },
      { baseId: 2, baseName: 'B', written: 0, pending: 2, skipped: 1, rejectedSensitive: 1 },
    ]);
    expect(summary.totals).toEqual({ written: 2, pending: 3, skipped: 1, rejectedSensitive: 1 });
    expect(summary.bases).toHaveLength(2);
  });
});
