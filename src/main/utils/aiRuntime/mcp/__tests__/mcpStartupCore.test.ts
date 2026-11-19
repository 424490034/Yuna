/**
 * @jest-environment node
 */
// info mcpStartupCore 单测：窗口解析优先级 / 非法值回落 / 0 等待全部 / 超时返回在途任务并收敛迟到结果

import {
  DEFAULT_MCP_STARTUP_TIMEOUT_MS,
  MAX_MCP_STARTUP_TIMEOUT_MS,
  normalizeMcpStartupTimeoutMs,
  resolveMcpStartupTimeoutMs,
  runMcpStartupWindow,
} from '../mcpStartupCore';

/** 构造可控任务 */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('resolveMcpStartupTimeoutMs 启动窗口解析', () => {
  it('未配置时取默认 250ms', () => {
    expect(resolveMcpStartupTimeoutMs(undefined, '')).toBe(DEFAULT_MCP_STARTUP_TIMEOUT_MS);
  });

  it('设置值优先于默认值', () => {
    expect(resolveMcpStartupTimeoutMs(5000, '')).toBe(5000);
  });

  it('env 优先于设置值（0 表示等待全部）', () => {
    expect(resolveMcpStartupTimeoutMs(5000, '0')).toBe(0);
    expect(resolveMcpStartupTimeoutMs(5000, '1200')).toBe(1200);
  });

  it('env 非法时回落设置值，再回落默认值', () => {
    expect(resolveMcpStartupTimeoutMs(800, 'bad')).toBe(800);
    expect(resolveMcpStartupTimeoutMs(undefined, '-1')).toBe(DEFAULT_MCP_STARTUP_TIMEOUT_MS);
  });

  it('超大值收敛到上限', () => {
    expect(normalizeMcpStartupTimeoutMs(MAX_MCP_STARTUP_TIMEOUT_MS + 1)).toBe(MAX_MCP_STARTUP_TIMEOUT_MS);
  });
});

describe('runMcpStartupWindow 有界等待', () => {
  it('窗口内全部完成时返回全部结果且不标记超时', async () => {
    const result = await runMcpStartupWindow({
      tasks: [Promise.resolve('a'), Promise.resolve('b')],
      timeoutMs: 1000,
    });
    expect(result.timedOut).toBe(false);
    expect(result.pending).toHaveLength(0);
    expect(result.results).toEqual([
      { status: 'fulfilled', value: 'a' },
      { status: 'fulfilled', value: 'b' },
    ]);
  });

  it('窗口到期返回在途任务，迟到结果只收敛一次且不阻塞调用方', async () => {
    const slow = deferred<string>();
    const late: PromiseSettledResult<string>[] = [];
    const startedAt = Date.now();
    const result = await runMcpStartupWindow({
      tasks: [Promise.resolve('fast'), slow.promise],
      timeoutMs: 20,
      onLateSettled: (settled) => late.push(settled),
    });
    // info 窗口到期立即返回，不等慢任务
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(result.timedOut).toBe(true);
    expect(result.results).toEqual([{ status: 'fulfilled', value: 'fast' }]);
    expect(result.pending).toHaveLength(1);
    expect(late).toHaveLength(0);

    slow.resolve('late-value');
    await slow.promise;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(late).toEqual([{ status: 'fulfilled', value: 'late-value' }]);
  });

  it('超时任务的迟到失败也交给清理回调（不产生未处理拒绝）', async () => {
    const slow = deferred<string>();
    const late: PromiseSettledResult<string>[] = [];
    const result = await runMcpStartupWindow({
      tasks: [slow.promise],
      timeoutMs: 10,
      onLateSettled: (settled) => late.push(settled),
    });
    expect(result.pending).toHaveLength(1);
    slow.reject(new Error('connect failed'));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(late).toHaveLength(1);
    expect(late[0]?.status).toBe('rejected');
  });

  it('0 表示等待全部连接落定', async () => {
    const slow = deferred<string>();
    setTimeout(() => slow.resolve('done'), 20);
    const result = await runMcpStartupWindow({ tasks: [slow.promise], timeoutMs: 0 });
    expect(result.timedOut).toBe(false);
    expect(result.pending).toHaveLength(0);
    expect(result.results).toEqual([{ status: 'fulfilled', value: 'done' }]);
  });
});
