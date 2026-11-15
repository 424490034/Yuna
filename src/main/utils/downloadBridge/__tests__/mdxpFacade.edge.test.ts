/**
 * @jest-environment node
 */
import { BridgeError } from '../errors';
import {
  ARIA2_ID,
  MEDIA_ID,
  createMdxpHarness,
  get,
  makeDetail,
  rawPost,
  rpc,
  type MdxpHarness,
} from './helpers/mdxpHarness';

/** 测试环境 */
let harness: MdxpHarness | null = null;

describe('desktop MDXP facade endpoints', () => {
  beforeEach(async () => {
    harness = await createMdxpHarness();
    const current = harness;
    current.tasksMock.details.mockResolvedValue([
      makeDetail({ id: ARIA2_ID, status: 'downloading' }),
    ]);
    current.tasksMock.detail.mockImplementation(async (id: string) => {
      return id === ARIA2_ID
        ? makeDetail({ id: ARIA2_ID, status: 'downloading' })
        : null;
    });
  });

  afterEach(async () => {
    await harness?.cleanup();
    harness = null;
  });

  it('returns JSON-RPC authentication errors only for the MDXP routes', async () => {
    const current = harness as MdxpHarness;
    const missing = await rpc(current.port, undefined, {
      jsonrpc: '2.0',
      id: 1,
      method: 'system/ping',
      params: {},
    });
    expect(missing.status).toBe(401);
    expect(missing.body?.error).toMatchObject({ code: -32003 });

    const invalid = await rpc(current.port, 'invalid-token-value-1234567890', {
      jsonrpc: '2.0',
      id: 2,
      method: 'system/ping',
      params: {},
    });
    expect(invalid.status).toBe(401);
    expect(invalid.body?.error).toMatchObject({ code: -32003 });

    const wrongOrigin = await rpc(
      current.port,
      current.token,
      { jsonrpc: '2.0', id: 3, method: 'system/ping', params: {} },
      { origin: `chrome-extension://${'b'.repeat(32)}` },
    );
    expect(wrongOrigin.status).toBe(403);
    expect(wrongOrigin.body?.error).toMatchObject({ code: -32003 });

    const webOrigin = await rpc(
      current.port,
      current.token,
      { jsonrpc: '2.0', id: 3, method: 'system/ping', params: {} },
      { origin: 'https://evil.example' },
    );
    expect(webOrigin.status).toBe(403);
    expect(webOrigin.body?.error).toMatchObject({ code: -32003 });

    const events = await get(current.port, '/mdxp/events');
    expect(events.status).toBe(401);
    expect(events.body?.error).toMatchObject({ code: -32003 });
  });

  it('maps invalid requests, unknown methods and parse failures', async () => {
    const current = harness as MdxpHarness;
    const unknown = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 4,
      method: 'download/unknown',
      params: {},
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body?.error).toMatchObject({ code: -32601 });

    const invalidRequest = await rpc(current.port, current.token, {
      id: 5,
      method: 'system/ping',
      params: {},
    });
    expect(invalidRequest.status).toBe(400);
    expect(invalidRequest.body?.error).toMatchObject({ code: -32600 });

    const invalidParams = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 6,
      method: 'task/pause',
      params: {},
    });
    expect(invalidParams.status).toBe(400);
    expect(invalidParams.body?.error).toMatchObject({ code: -32602 });

    const parseError = await rawPost(current.port, current.token, '{"jsonrpc":');
    expect(parseError.status).toBe(400);
    expect(parseError.body?.error).toMatchObject({ code: -32700 });
  });

  it('maps unavailable engines to resource unavailable', async () => {
    const current = harness as MdxpHarness;
    current.tasksMock.pause.mockRejectedValue(
      new BridgeError('engine-unavailable', '下载引擎尚未就绪', 503),
    );
    const result = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 7,
      method: 'task/pause',
      params: { taskId: ARIA2_ID },
    });
    expect(result.status).toBe(503);
    expect(result.body?.error).toMatchObject({
      code: -32002,
      message: '下载引擎尚未就绪',
    });
  });

  it('maps unexpected failures to internal errors', async () => {
    const current = harness as MdxpHarness;
    current.tasksMock.remove.mockRejectedValue(new Error('boom'));
    const result = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 12,
      method: 'task/remove',
      params: { taskId: ARIA2_ID },
    });
    expect(result.status).toBe(500);
    expect(result.body?.error).toMatchObject({
      code: -32603,
      message: '桥接服务内部错误',
    });
  });

  it('submits download/add through the legacy submission service', async () => {
    const current = harness as MdxpHarness;
    const result = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 8,
      method: 'download/add',
      params: {
        url: 'https://downloads.example.com/a.bin',
        filename: 'a.bin',
        headers: { 'X-Test': '1' },
        cookies: [{ name: 'sid', value: '1' }],
        referrer: 'https://example.com',
        userAgent: 'TestAgent/1.0',
        media: { kind: 'hls' },
      },
    });
    expect(result.status).toBe(200);
    expect(current.submitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://downloads.example.com/a.bin',
        filename: 'a.bin',
        media: expect.objectContaining({ kind: 'hls' }),
      }),
    );
    expect(result.body?.result).toMatchObject({
      taskId: ARIA2_ID,
      duplicate: false,
      task: {
        id: ARIA2_ID,
        status: 'downloading',
        bytesDone: 250,
        bytesTotal: 1000,
      },
    });
  });

  it('rejects download/add without a URL and never calls the submitter', async () => {
    const current = harness as MdxpHarness;
    const result = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 9,
      method: 'download/add',
      params: { filename: 'missing.bin' },
    });
    expect(result.status).toBe(400);
    expect(result.body?.error).toMatchObject({ code: -32602 });
    expect(current.submitMock).not.toHaveBeenCalled();
  });

  it('accepts media UUID and aria2 GID through the task get route', async () => {
    const current = harness as MdxpHarness;
    current.tasksMock.detail.mockImplementation(async (id: string) => {
      if (id === MEDIA_ID) {
        return makeDetail({ id: MEDIA_ID, status: 'completed', type: 'dash' });
      }
      return id === ARIA2_ID
        ? makeDetail({ id: ARIA2_ID, status: 'downloading' })
        : null;
    });
    const media = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 11,
      method: 'task/get',
      params: { taskId: MEDIA_ID },
    });
    expect(
      (media.body as { result: { task: { id: string; type: string } } }).result
        .task,
    ).toMatchObject({ id: MEDIA_ID, type: 'dash' });
  });
});
