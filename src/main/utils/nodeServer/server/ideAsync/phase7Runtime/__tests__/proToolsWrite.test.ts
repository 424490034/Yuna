/**
 * 专业工具域写入动作测试 — 默认关闭、显式注册、工作目录约束、真实提交与取消。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dispatchPhase7Runtime } from '../core';

jest.setTimeout(20000);

/** 临时工作目录与允许根 */
let root = '';
/** 快速完成脚本路径 */
let quickScript = '';
/** 快速完成标记路径 */
let quickMarker = '';
/** 长时间运行脚本路径 */
let slowScript = '';

/** 等待文件出现 */
async function waitForFile(file: string, timeoutMs = 4000): Promise<boolean> {
  /** 开始时刻 */
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (fs.existsSync(file)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

/** 构造显式注册的提交负载 */
function buildPayload(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    enabled: true,
    tool: 'markit',
    cwd: root,
    allowedRoots: [root],
    tools: {
      markit: { enabled: true, executablePath: process.execPath },
    },
    timeoutMs: 5000,
    maxOutputBytes: 65536,
    ...overrides,
  };
}

/** 读取动作数据 */
async function readAction(
  action: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  /** 调度响应 */
  const response = await dispatchPhase7Runtime({ domain: 'proTools', action, payload });
  expect(response.ok).toBe(true);
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response.data as Record<string, unknown>;
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-protools-'));
  quickScript = path.join(root, 'quick.cjs');
  quickMarker = path.join(root, 'quick-marker.txt');
  slowScript = path.join(root, 'slow.cjs');
  fs.writeFileSync(
    quickScript,
    "require('node:fs').writeFileSync(process.argv[2], 'done');",
    'utf8',
  );
  fs.writeFileSync(slowScript, 'setInterval(() => {}, 1000);', 'utf8');
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('proTools 域默认关闭', () => {
  it('状态保持全部工具关闭且无网络', async () => {
    /** 状态数据 */
    const data = await readAction('status', {});
    expect(data.domain).toBe('proTools');
    expect(data.networkEnabled).toBe(false);
    expect(data.enabledCount).toBe(0);
    /** 工具状态 */
    const tools = data.tools as Array<{ enabled: boolean }>;
    expect(tools.every((tool) => tool.enabled === false)).toBe(true);
  });

  it('未显式启用时 submit 被拒绝', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'proTools',
      action: 'submit',
      payload: buildPayload({ enabled: false }),
    });
    expect(response).toMatchObject({ ok: false, code: 'denied' });
  });
});

describe('proTools 域提交与取消', () => {
  it('显式注册后执行真实进程并留下标记', async () => {
    /** 提交数据 */
    const submitted = await readAction(
      'submit',
      buildPayload({ args: [quickScript, quickMarker] }),
    );
    /** 任务快照 */
    const job = submitted.job as { id: string; status: string; request: { cwd: string } };
    expect(job.id).toBeTruthy();
    expect(job.status).toBe('queued');
    expect(job.request.cwd).toBe(path.resolve(root));
    expect(await waitForFile(quickMarker)).toBe(true);

    /** 取消后的结算快照 */
    const cancelled = await readAction('cancel', { jobId: job.id });
    /** 任务结果 */
    const result = cancelled.job as { status: string };
    expect(result.status).toBe('succeeded');
  });

  it('取消长时间运行的任务', async () => {
    /** 提交数据 */
    const submitted = await readAction('submit', buildPayload({ args: [slowScript] }));
    /** 任务快照 */
    const job = submitted.job as { id: string; status: string };
    expect(job.id).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 120));

    /** 取消数据 */
    const cancelled = await readAction('cancel', { jobId: job.id });
    /** 取消后的任务 */
    const result = cancelled.job as { status: string; failure: { code: string } | null };
    expect(result.status).toBe('cancelled');
    expect(result.failure?.code).toBe('cancelled');
  });
});

describe('proTools 域拒绝不安全输入', () => {
  it('缺少注册表映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'proTools',
      action: 'submit',
      payload: { enabled: true, tool: 'markit', cwd: root, allowedRoots: [root] },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('工作目录越出允许根时拒绝', async () => {
    /** 允许根之外的目录 */
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-protools-outside-'));
    try {
      /** 拒绝响应 */
      const response = await dispatchPhase7Runtime({
        domain: 'proTools',
        action: 'submit',
        payload: buildPayload({ cwd: outside }),
      });
      expect(response).toMatchObject({ ok: false, code: 'denied' });
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('可执行文件不存在时拒绝', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'proTools',
      action: 'submit',
      payload: buildPayload({
        tools: {
          markit: { enabled: true, executablePath: path.join(root, 'missing-tool') },
        },
      }),
    });
    expect(response).toMatchObject({ ok: false, code: 'denied' });
  });

  it('参数类型非法映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'proTools',
      action: 'submit',
      payload: buildPayload({ args: 'not-an-array' }),
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('取消未知任务映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'proTools',
      action: 'cancel',
      payload: { jobId: 'missing-job' },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('取消缺少任务标识映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'proTools',
      action: 'cancel',
      payload: {},
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });
});
