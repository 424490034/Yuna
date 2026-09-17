/**
 * providerOauthDefaultModel 测试 — 登录后默认模型决策纯核
 * 对齐 Async appendOAuthLoginProvider：已有默认保持不变；无默认时选偏好 requestName 条目，回落首个条目
 */
import { computeDefaultModel, PREFERRED_OAUTH_MODEL_REQUEST_NAME } from '../providerOauthDefaultModel';

describe('computeDefaultModel', () => {
  it('已有默认模型时返回 undefined（前端不覆盖用户选择）', () => {
    const result = computeDefaultModel({
      kind: 'codex',
      currentDefault: 'existing-model-id',
      providerId: 'p1',
      entries: [{ id: 'e1', providerId: 'p1', requestName: 'gpt-5.3-codex' }],
    });
    expect(result).toBeUndefined();
  });

  it('无默认时返回偏好 requestName 命中的条目 id', () => {
    const result = computeDefaultModel({
      kind: 'codex',
      providerId: 'p1',
      entries: [
        { id: 'entry-a', providerId: 'p1', requestName: 'gpt-5.2' },
        { id: 'entry-b', providerId: 'p1', requestName: 'gpt-5.3-codex' },
      ],
    });
    expect(result).toBe('entry-b');
    expect(PREFERRED_OAUTH_MODEL_REQUEST_NAME.codex).toBe('gpt-5.3-codex');
  });

  it('无偏好命中时回落该 provider 首个条目', () => {
    const result = computeDefaultModel({
      kind: 'antigravity',
      providerId: 'p2',
      entries: [
        { id: 'entry-x', providerId: 'p2', requestName: 'gemini-3-pro' },
        { id: 'entry-y', providerId: 'p2', requestName: 'gemini-3-pro-preview' },
      ],
    });
    expect(result).toBe('entry-y');
  });

  it('只在该 provider 名下条目中挑选，不串到其他 provider', () => {
    const result = computeDefaultModel({
      kind: 'claude',
      providerId: 'p3',
      entries: [
        { id: 'other-1', providerId: 'p9', requestName: 'claude-sonnet-4-5-20250929' },
        { id: 'mine-1', providerId: 'p3', requestName: 'claude-sonnet-4-6' },
      ],
    });
    expect(result).toBe('mine-1');
  });

  it('provider 无条目时返回 undefined', () => {
    const result = computeDefaultModel({
      kind: 'claude',
      providerId: 'p-empty',
      entries: [{ id: 'e', providerId: 'other', requestName: 'x' }],
    });
    expect(result).toBeUndefined();
  });

  it('claude 偏好命中 Sonnet 5（2026-09 更新）', () => {
    const result = computeDefaultModel({
      kind: 'claude',
      providerId: 'p-cl',
      entries: [
        { id: 'old', providerId: 'p-cl', requestName: 'claude-sonnet-4-5-20250929' },
        { id: 'new', providerId: 'p-cl', requestName: 'claude-sonnet-5' },
      ],
    });
    expect(result).toBe('new');
  });
});
