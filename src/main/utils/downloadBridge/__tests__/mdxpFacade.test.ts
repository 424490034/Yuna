/**
 * @jest-environment node
 */
import {
  ARIA2_ID,
  MEDIA_ID,
  createMdxpHarness,
  get,
  makeDetail,
  rpc,
  type MdxpHarness,
  type TaskControllerMock,
} from './helpers/mdxpHarness';

/** 测试环境 */
let harness: MdxpHarness | null = null;

/** 三组任务详情 */
const details = () => [
  makeDetail({ id: ARIA2_ID, status: 'downloading' }),
  makeDetail({
    id: MEDIA_ID,
    status: 'completed',
    type: 'hls',
    name: 'movie.mp4',
    bytesDone: 1000,
    bytesTotal: 0,
    progress: 1,
    speedBps: 0,
    etaSec: null,
    finalPath: 'C:/downloads/movie.mp4',
  }),
  makeDetail({
    id: 'bbb2',
    status: 'completed',
    type: 'ftp',
    name: 'archive.iso',
    bytesDone: 1000,
    progress: 1,
    speedBps: 0,
    etaSec: 0,
  }),
];

describe('desktop MDXP facade', () => {
  beforeEach(async () => {
    harness = await createMdxpHarness();
    const current = harness;
    current.tasksMock.details.mockResolvedValue(details());
    current.tasksMock.detail.mockImplementation(async (id: string) => {
      return details().find((task) => task.id === id) ?? null;
    });
  });

  afterEach(async () => {
    await harness?.cleanup();
    harness = null;
  });

  it('initializes with capabilities and answers ping', async () => {
    const current = harness as MdxpHarness;
    const init = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 1,
      method: 'yuna/initialize',
      params: { protocolVersion: '1.0' },
    });
    expect(init.status).toBe(200);
    const initResult = (init.body as { result: Record<string, unknown> }).result;
    expect(initResult.protocolVersion).toBe('1.0');
    expect(initResult.methods).toContain('task/list');
    expect((initResult.capabilities as Record<string, boolean>).downloadAdd).toBe(true);

    const ping = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 'p1',
      method: 'system/ping',
      params: { sentAt: 123 },
    });
    expect(ping.status).toBe(200);
    expect(ping.body).toMatchObject({
      jsonrpc: '2.0',
      id: 'p1',
      result: { sentAt: 123 },
    });
    expect(
      (ping.body as { result: { recvAt: number } }).result.recvAt,
    ).toEqual(expect.any(Number));
  });

  it('exposes a sanitized discovery document without authentication', async () => {
    const current = harness as MdxpHarness;
    const result = await get(current.port, '/discovery');
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      apiVersion: '1.0',
      protocol: 'jsonrpc-2.0',
      transport: { rpc: '/mdxp', events: '/mdxp/events' },
      auth: { type: 'bearer', fromQuery: false },
    });
    expect(result.body?.methods).toContain('stats/get');
    const instance = result.body?.instance as Record<string, unknown>;
    expect(instance.app).toBe('yuna-download-bridge');
    expect(instance.address).toBeUndefined();
    expect(instance.port).toBeUndefined();
  });

  it('paginates merged tasks and reports the pre-pagination total', async () => {
    const current = harness as MdxpHarness;
    const firstPage = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 2,
      method: 'task/list',
      params: { status: 'completed', limit: 1, offset: 0 },
    });
    expect(firstPage.status).toBe(200);
    const firstResult = (
      firstPage.body as {
        result: { tasks: Array<{ id: string }>; total: number };
      }
    ).result;
    expect(firstResult.total).toBe(2);
    expect(firstResult.tasks.map((task) => task.id)).toEqual([MEDIA_ID]);

    const secondPage = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 3,
      method: 'task/list',
      params: { status: 'completed', limit: 1, offset: 1 },
    });
    const secondResult = (
      secondPage.body as {
        result: { tasks: Array<{ id: string }>; total: number };
      }
    ).result;
    expect(secondResult.total).toBe(2);
    expect(secondResult.tasks.map((task) => task.id)).toEqual(['bbb2']);

    const invalid = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 4,
      method: 'task/list',
      params: { status: 'bogus' },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body?.error).toMatchObject({ code: -32602 });
  });

  it('returns task details with null-safe fields and null for missing ids', async () => {
    const current = harness as MdxpHarness;
    const found = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 5,
      method: 'task/get',
      params: { taskId: ARIA2_ID },
    });
    const foundTask = (found.body as { result: { task: Record<string, unknown> } })
      .result.task;
    expect(foundTask).toMatchObject({
      id: ARIA2_ID,
      type: 'http',
      status: 'downloading',
      progress: 0.25,
      bytesDone: 250,
      bytesTotal: 1000,
      speedBps: 512,
      etaSec: 2,
      saveDir: 'C:/downloads',
      createdAt: 1,
      finishedAt: 0,
      finalPath: null,
      error: null,
      errorCode: null,
      infoHash: null,
    });

    const missing = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 6,
      method: 'task/get',
      params: { taskId: 'ffff' },
    });
    expect((missing.body as { result: { task: unknown } }).result.task).toBeNull();
  });

  it('delegates pause, resume, remove and cancel for media UUID and aria2 GID', async () => {
    const current = harness as MdxpHarness;
    const cases: Array<[string, keyof TaskControllerMock]> = [
      ['task/pause', 'pause'],
      ['task/resume', 'resume'],
      ['task/remove', 'remove'],
      ['download/cancel', 'remove'],
    ];
    for (const [method, action] of cases) {
      for (const taskId of [MEDIA_ID, ARIA2_ID]) {
        const response = await rpc(current.port, current.token, {
          jsonrpc: '2.0',
          id: `${method}-${taskId}`,
          method,
          params: { taskId },
        });
        expect(response.status).toBe(200);
        expect(response.body?.result).toMatchObject({ ok: true });
        expect(current.tasksMock[action]).toHaveBeenCalledWith(taskId);
      }
    }
  });

  it('reports stats and engine status', async () => {
    const current = harness as MdxpHarness;
    const stats = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 7,
      method: 'stats/get',
      params: {},
    });
    expect(stats.body?.result).toMatchObject({
      downloadSpeed: 512,
      uploadSpeed: 0,
      numActive: 1,
      numWaiting: 0,
      numStopped: 2,
      activeTasks: 1,
      stoppedTasks: 2,
    });

    const engine = await rpc(current.port, current.token, {
      jsonrpc: '2.0',
      id: 8,
      method: 'engine/status',
      params: {},
    });
    expect(engine.body?.result).toMatchObject({
      state: 'ready',
      version: '1.2.3',
      error: null,
    });
    expect(current.engineStatusMock).toHaveBeenCalled();
  });

  it('keeps the legacy health route unchanged', async () => {
    const current = harness as MdxpHarness;
    const health = await get(current.port, '/health');
    expect(health.status).toBe(200);
    expect(health.body?.app).toBe('yuna-download-bridge');
  });
});
