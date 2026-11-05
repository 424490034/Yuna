// info 技能市场详情 handler 测试
// info 覆盖 clawhub 远程 README 拉取与各失败路径的降级行为

// info 模拟 logger，便于断言失败告警
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { skillManagerDetailHandler } from '../skillManagerDetail';
import { aiLogger } from '../../../../logger';

// info 详情请求体（测试用）
interface DetailRequestInput {
  source: 'clawhub' | 'claude-plugins' | 'skills.sh';
  slug?: string;
  installIdentifier: string;
  name?: string;
  description?: string;
  version?: string;
  author?: string;
}

// info 构造 nodeServer handler 入参（允许构造缺失字段的非法请求）
function buildRequest(body: Partial<DetailRequestInput>) {
  return {
    requestBody: { body },
  } as unknown as { requestBody: { body: DetailRequestInput } };
}

// info 构造带 JSON content-type 的成功响应对象
function jsonResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json; charset=utf-8' },
    json: async () => payload,
  } as unknown as Response;
}

describe('skillManagerDetail handler', () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    // info jsdom 环境未内置 fetch，先挂载占位实现再监听
    if (typeof globalThis.fetch !== 'function') {
      globalThis.fetch = jest.fn() as unknown as typeof fetch;
    }
    fetchSpy = jest.spyOn(globalThis, 'fetch');
    jest.clearAllMocks();
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    jest.useRealTimers();
  });

  it('clawhub 源命中远程详情时返回 readme', async () => {
    jest.useFakeTimers();
    fetchSpy.mockResolvedValue(
      jsonResponse({
        name: '远程名称',
        summary: '远程摘要',
        readme: '# 使用说明',
      }),
    );

    const result = await skillManagerDetailHandler(
      buildRequest({
        source: 'clawhub',
        slug: 'demo-skill',
        installIdentifier: 'demo-skill',
        name: '卡片名称',
      }),
    );

    expect(fetchSpy.mock.calls[0][0]).toBe('https://clawhub.ai/api/v1/skills/demo-skill');
    // info 请求必须携带 JSON 内容协商头
    expect(fetchSpy.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        method: 'GET',
        headers: { Accept: 'application/json' },
      }),
    );
    expect(result.data.ok).toBe(true);
    expect(result.data.detail.name).toBe('卡片名称');
    expect(result.data.detail.readmeSource).toBe('remote');
    expect(result.data.detail.readme).toBe('# 使用说明');
    // info 请求结束后超时定时器必须被清理
    expect(jest.getTimerCount()).toBe(0);
  });

  it('clawhub 返回非 2xx 时降级基础字段', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    } as unknown as Response);

    const result = await skillManagerDetailHandler(
      buildRequest({
        source: 'clawhub',
        slug: 'missing-skill',
        installIdentifier: 'missing-skill',
        name: '兜底名称',
        description: '兜底描述',
      }),
    );

    expect(result.data.ok).toBe(true);
    expect(result.data.detail.readmeSource).toBe('none');
    expect(result.data.detail.readme).toBeUndefined();
    expect(result.data.detail.name).toBe('兜底名称');
    expect(result.data.detail.description).toBe('兜底描述');
  });

  it('clawhub 请求抛错时降级基础字段', async () => {
    fetchSpy.mockRejectedValue(new Error('network down'));

    const result = await skillManagerDetailHandler(
      buildRequest({
        source: 'clawhub',
        slug: 'demo-skill',
        installIdentifier: 'demo-skill',
        name: '兜底名称',
      }),
    );

    expect(result.data.ok).toBe(true);
    expect(result.data.detail.readmeSource).toBe('none');
    expect(result.data.detail.name).toBe('兜底名称');
  });

  it('clawhub 返回非 JSON 时降级基础字段', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => {
        throw new Error('invalid json');
      },
    } as unknown as Response);

    const result = await skillManagerDetailHandler(
      buildRequest({
        source: 'clawhub',
        slug: 'demo-skill',
        installIdentifier: 'demo-skill',
        name: '兜底名称',
      }),
    );

    expect(result.data.ok).toBe(true);
    expect(result.data.detail.readmeSource).toBe('none');
  });

  it('clawhub 返回非 JSON content-type 时降级并记录 warn', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => 'text/html; charset=utf-8' },
      json: async () => ({ readme: '# 不应被解析' }),
    } as unknown as Response);

    const result = await skillManagerDetailHandler(
      buildRequest({
        source: 'clawhub',
        slug: 'demo-skill',
        installIdentifier: 'demo-skill',
        name: '兜底名称',
      }),
    );

    expect(result.data.ok).toBe(true);
    expect(result.data.detail.readmeSource).toBe('none');
    expect(result.data.detail.readme).toBeUndefined();
    expect(result.data.detail.name).toBe('兜底名称');
    // info 失败原因需记录到 warn 日志
    const warnMock = aiLogger.warn as unknown as jest.Mock;
    expect(warnMock).toHaveBeenCalledTimes(1);
    expect(String(warnMock.mock.calls[0][0])).toContain('非 JSON content-type');
  });

  it('缺失 installIdentifier 时宽松降级不抛错', async () => {
    const result = await skillManagerDetailHandler(
      buildRequest({ source: 'clawhub' }),
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.data.ok).toBe(true);
    expect(result.data.detail.slug).toBe('unknown');
    expect(result.data.detail.readmeSource).toBe('none');
  });

  it('installIdentifier 非字符串时宽松降级不抛错', async () => {
    const result = await skillManagerDetailHandler(
      buildRequest({
        source: 'clawhub',
        installIdentifier: 123 as unknown as string,
      }),
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.data.ok).toBe(true);
    expect(result.data.detail.slug).toBe('unknown');
    expect(result.data.detail.readmeSource).toBe('none');
  });

  it('claude-plugins 源不发请求直接降级', async () => {
    const result = await skillManagerDetailHandler(
      buildRequest({
        source: 'claude-plugins',
        slug: 'owner/repo/demo',
        installIdentifier: 'owner/repo/demo',
        name: '插件技能',
        version: '1.0.0',
        author: 'owner',
      }),
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.data.ok).toBe(true);
    expect(result.data.detail.readmeSource).toBe('none');
    expect(result.data.detail.slug).toBe('owner/repo/demo');
    expect(result.data.detail.version).toBe('1.0.0');
    expect(result.data.detail.author).toBe('owner');
  });

  it('skills.sh 源不发请求直接降级', async () => {
    const result = await skillManagerDetailHandler(
      buildRequest({
        source: 'skills.sh',
        slug: 'owner/repo/demo',
        installIdentifier: 'owner/repo/demo',
        name: '技能',
      }),
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.data.ok).toBe(true);
    expect(result.data.detail.readmeSource).toBe('none');
    expect(result.data.detail.source).toBe('skills.sh');
  });
});
