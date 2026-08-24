/**
 * @jest-environment node
 */
// info FluxImageAgent 单元测试
// info 覆盖：getTask/generateImage 请求遇到上游非 2xx 时，抛出的错误携带上游 HTTP 状态码
// info 目的：nodeServer router 依赖 err.statusCode 决定响应状态码，避免无效 taskId 等被包装成裸 500

import { FluxImageAgent } from '../fluxImage';

// info 模拟 AI 控制模型配置（fluxImage.ts 依赖 AIControlModel.query 读取 baseUrl/apiKey）
jest.mock('../../../nodeServer/store/ai/control', () => ({
  AIControlModel: {
    query: jest.fn(() => ({
      aiUrl: 'https://api.example.com',
      apiKey: 'test-key',
    })),
  },
}));

// info 模拟日志，避免真实输出
jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), error: jest.fn() },
}));

describe('FluxImageAgent - 上游状态码透传', () => {
  afterEach(() => {
    // info 恢复全局 fetch mock，避免用例间污染
    jest.restoreAllMocks();
  });

  const mockFetch = (status: number, statusText: string, body: string) => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      statusText,
      text: async () => body,
    } as Response);
  };

  // info getTask 上游 404（任务不存在）应抛带 statusCode=404 的错误
  it('getTask 上游 404 应抛带 statusCode=404 的错误', async () => {
    mockFetch(404, 'Not Found', 'no result');
    const agent = FluxImageAgent.getInstance();
    await expect(agent.getTask('not-exist')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  // info getTask 上游 401（鉴权失败）应抛带 statusCode=401 的错误
  it('getTask 上游 401 应抛带 statusCode=401 的错误', async () => {
    mockFetch(401, 'Unauthorized', 'bad key');
    const agent = FluxImageAgent.getInstance();
    await expect(agent.getTask('task-1')).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  // info generateImage 上游 400 应抛带 statusCode=400 的错误
  it('generateImage 上游 400 应抛带 statusCode=400 的错误', async () => {
    mockFetch(400, 'Bad Request', 'bad prompt');
    const agent = FluxImageAgent.getInstance();
    await expect(
      agent.generateImage({ prompt: 'bad' }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  // info 上游 2xx 应正常返回 JSON 数据
  it('getTask 上游 200 应返回数据', async () => {
    // info 使用 spyOn 替代直接赋值，保持 fetch 类型完整（含 preconnect 等属性）
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({ id: 'task-1', status: 'success' }),
    } as Response);
    const agent = FluxImageAgent.getInstance();
    const data = await agent.getTask('task-1');
    expect(data).toMatchObject({ id: 'task-1', status: 'success' });
  });

  // info 网络错误（fetch 本身抛错）应原样抛出（无 statusCode，router 按 500 处理）
  it('网络错误应原样抛出', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('ECONNREFUSED'));
    const agent = FluxImageAgent.getInstance();
    await expect(agent.getTask('task-1')).rejects.toThrow('ECONNREFUSED');
  });
});
