/**
 * 启动域写入动作测试 — 真实子进程启动、列举、停止、根目录约束与无 Shell 拒绝。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dispatchPhase7Runtime } from '../core';

jest.setTimeout(20000);

/** 临时根目录（同时是允许根与工作目录） */
let root = '';
/** 探针脚本路径 */
let probeScript = '';
/** 探针输出标记路径 */
let probeMarker = '';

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

/** 读取启动数据 */
async function startLaunch(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  /** 调度响应 */
  const response = await dispatchPhase7Runtime({ domain: 'launch', action: 'start', payload });
  expect(response.ok).toBe(true);
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response.data as Record<string, unknown>;
}

/** 停止全部遗留启动 */
async function stopAllLaunches(): Promise<void> {
  /** 列举响应 */
  const response = await dispatchPhase7Runtime({ domain: 'launch', action: 'list' });
  if (!response.ok) {
    return;
  }
  /** 进程快照列表 */
  const processes = (response.data as { processes?: Array<{ id: string }> }).processes ?? [];
  await Promise.all(
    processes.map((process) =>
      dispatchPhase7Runtime({
        domain: 'launch',
        action: 'stop',
        payload: { launchId: process.id },
      }),
    ),
  );
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-launch-'));
  probeScript = path.join(root, 'probe.cjs');
  probeMarker = path.join(root, 'probe-marker.txt');
  fs.writeFileSync(
    probeScript,
    "require('node:fs').writeFileSync(process.argv[2], process.cwd());",
    'utf8',
  );
});

afterEach(async () => {
  await stopAllLaunches();
  fs.rmSync(probeMarker, { force: true });
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('launch 域只读状态', () => {
  it('默认无活跃进程且 list 与 status 同源', async () => {
    /** 状态响应 */
    const status = await dispatchPhase7Runtime({ domain: 'launch', action: 'status' });
    /** 列举响应 */
    const list = await dispatchPhase7Runtime({ domain: 'launch', action: 'list' });
    expect(status.ok && list.ok).toBe(true);
    if (!status.ok || !list.ok) {
      return;
    }
    expect(status.data).toMatchObject({ domain: 'launch', activeCount: 0, processes: [] });
    expect(list.data).toMatchObject({ domain: 'launch', activeCount: 0, processes: [] });
  });
});

describe('launch 域 start', () => {
  it('启动真实进程、出现在列表中并可停止', async () => {
    /** 启动结果 */
    const data = await startLaunch({
      providerId: 'node',
      executable: process.execPath,
      args: [probeScript, probeMarker],
      cwd: root,
      allowedRoots: [root, path.dirname(process.execPath)],
      timeoutMs: 5000,
      owner: 'phase7-test',
    });
    /** 启动快照 */
    const launch = data.launch as { id: string; providerId: string; command: string };
    expect(launch.id).toBeTruthy();
    expect(launch.providerId).toBe('node');
    expect(await waitForFile(probeMarker)).toBe(true);
    expect(fs.realpathSync(fs.readFileSync(probeMarker, 'utf8'))).toBe(fs.realpathSync(root));

    /** 过滤后的列表响应 */
    const listed = await dispatchPhase7Runtime({
      domain: 'launch',
      action: 'list',
      payload: { owner: 'phase7-test' },
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) {
      return;
    }
    /** 进程快照 */
    const processes = (listed.data as { processes: Array<{ id: string; owner: string }> })
      .processes;
    expect(processes.some((process) => process.id === launch.id && process.owner === 'phase7-test')).toBe(
      true,
    );

    /** 停止响应 */
    const stopped = await dispatchPhase7Runtime({
      domain: 'launch',
      action: 'stop',
      payload: { launchId: launch.id },
    });
    expect(stopped.ok).toBe(true);
    if (stopped.ok) {
      expect((stopped.data as { launch: { id: string } }).launch.id).toBe(launch.id);
    }
  });

  it('工作目录越出允许根时拒绝', async () => {
    /** 允许根之外的目录 */
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-launch-outside-'));
    try {
      /** 拒绝响应 */
      const response = await dispatchPhase7Runtime({
        domain: 'launch',
        action: 'start',
        payload: {
          providerId: 'node',
          executable: process.execPath,
          args: [probeScript, probeMarker],
          cwd: outside,
          allowedRoots: [root, path.dirname(process.execPath)],
        },
      });
      expect(response).toMatchObject({ ok: false, code: 'denied' });
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('可执行文件不存在时拒绝', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'launch',
      action: 'start',
      payload: {
        providerId: 'node',
        executable: path.join(root, 'missing-node'),
        args: [probeScript],
        cwd: root,
        allowedRoots: [root, path.dirname(process.execPath)],
      },
    });
    expect(response).toMatchObject({ ok: false, code: 'denied' });
  });

  it('参数含 Shell 元字符时拒绝', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'launch',
      action: 'start',
      payload: {
        providerId: 'node',
        executable: process.execPath,
        args: [probeScript, 'safe; rm -rf /'],
        cwd: root,
        allowedRoots: [root, path.dirname(process.execPath)],
      },
    });
    expect(response).toMatchObject({ ok: false, code: 'denied' });
  });

  it('非法超时类型映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'launch',
      action: 'start',
      payload: {
        providerId: 'node',
        executable: process.execPath,
        cwd: root,
        allowedRoots: [root, path.dirname(process.execPath)],
        timeoutMs: 'fast',
      },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('缺少允许根时映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'launch',
      action: 'start',
      payload: {
        providerId: 'node',
        executable: process.execPath,
        cwd: root,
      },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });
});

describe('launch 域 stop', () => {
  it('未知启动标识映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'launch',
      action: 'stop',
      payload: { launchId: 'missing-launch' },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });
});
