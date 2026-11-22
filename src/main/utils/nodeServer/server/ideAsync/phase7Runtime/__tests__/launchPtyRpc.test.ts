/**
 * @jest-environment node
 */
/**
 * 启动域 PTY RPC 测试 — 默认关闭门禁与真实短生命周期 PTY 的完整往返。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { detectTerminalProviders } from '../../../../../aiRuntime/ide/launch/terminalLaunchCore';
import { dispatchPhase7Runtime } from '../core';
import type { Phase7RuntimeResponse } from '../types';

jest.setTimeout(30_000);

/** 测试归属标识 */
const OWNER = 'phase7-pty-rpc';

/** 临时根目录 */
let root = '';

/** 真实提供方标识 */
const providerId = process.platform === 'win32' ? 'powershell' : 'bash';

/** 真实提供方是否可用 */
let providerAvailable = false;

/** 调度并返回原始响应 */
function callRaw(
  action: string,
  payload: Record<string, unknown>,
): Promise<Phase7RuntimeResponse> {
  return dispatchPhase7Runtime({
    domain: 'launch',
    action,
    payload: { owner: OWNER, ...payload },
  });
}

/** 清理当前归属的全部会话 */
async function stopAllPty(): Promise<void> {
  /** 列举响应 */
  const listed = await callRaw('ptyList', { enabled: true });
  if (!listed.ok) {
    return;
  }
  /** 活跃会话 */
  const sessions = (listed.data as { sessions?: Array<{ sessionId: string }> }).sessions ?? [];
  await Promise.all(
    sessions.map((session) =>
      callRaw('ptyStop', { enabled: true, sessionId: session.sessionId }),
    ),
  );
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-pty-rpc-'));
  providerAvailable = detectTerminalProviders().some(
    (provider) => provider.id === providerId && provider.available,
  );
});

afterEach(async () => {
  await stopAllPty();
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('launch 域 PTY 门禁', () => {
  it('未显式启用时通过 RPC 返回 disabled', async () => {
    /** 门禁响应 */
    const response = await callRaw('ptyList', {});
    expect(response).toMatchObject({ ok: false, code: 'disabled' });
  });

  it('已注册全部 PTY 动作而不影响既有列表动作', async () => {
    /** 既有列举响应 */
    const legacy = await dispatchPhase7Runtime({ domain: 'launch', action: 'list' });
    expect(legacy.ok).toBe(true);
    for (const action of [
      'ptyStart',
      'ptyWrite',
      'ptyResize',
      'ptyStop',
      'ptyList',
      'ptyStatus',
      'ptyOutput',
    ]) {
      /** 每个 PTY 动作的注册响应 */
      const response = await dispatchPhase7Runtime({
        domain: 'launch',
        action,
        payload: { enabled: true, owner: OWNER, sessionId: 'ghost' },
      });
      if (!response.ok) {
        expect(response.code).not.toBe('unknown-action');
      }
    }
    /** 列举响应 */
    const listed = await callRaw('ptyList', { enabled: true });
    expect(listed).toMatchObject({ ok: true, data: { action: 'ptyList' } });
  });
});

describe('launch 域真实 PTY 往返', () => {
  it('启动、列举、状态、尺寸、写入、读取与停止真实短生命周期会话', async () => {
    if (!providerAvailable) {
      console.warn(`跳过真实 PTY 测试：提供方不可用 ${providerId}`);
      return;
    }
    /** 会话标识 */
    const sessionId = `rpc-${Date.now()}`;
    /** 启动响应 */
    const started = await callRaw('ptyStart', {
      enabled: true,
      providerId,
      cwd: root,
      allowedRoots: [root],
      sessionId,
      cols: 80,
      rows: 24,
    });
    expect(started.ok).toBe(true);
    if (!started.ok) {
      return;
    }
    /** 启动快照 */
    const session = (started.data as { session: { status: string; providerId: string } }).session;
    expect(session.status).toBe('running');
    expect(session.providerId).toBe(providerId);

    /** 列举响应 */
    const listed = await callRaw('ptyList', { enabled: true });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      /** 列举会话 */
      const sessions = (listed.data as { sessions: Array<{ sessionId: string }> }).sessions;
      expect(sessions.some((item) => item.sessionId === sessionId)).toBe(true);
    }

    /** 状态响应 */
    const status = await callRaw('ptyStatus', { enabled: true, sessionId });
    expect(status.ok).toBe(true);

    /** 尺寸响应 */
    const resized = await callRaw('ptyResize', {
      enabled: true,
      sessionId,
      cols: 100,
      rows: 30,
    });
    expect(resized.ok).toBe(true);
    if (resized.ok) {
      expect((resized.data as { session: { cols: number; rows: number } }).session).toMatchObject({
        cols: 100,
        rows: 30,
      });
    }

    /** 写入响应 */
    const written = await callRaw('ptyWrite', {
      enabled: true,
      sessionId,
      data: '\r',
    });
    expect(written).toMatchObject({ ok: true, data: { writtenBytes: 1 } });

    /** 输出响应 */
    const output = await callRaw('ptyOutput', {
      enabled: true,
      sessionId,
      maxChars: 4_096,
    });
    expect(output.ok).toBe(true);
    if (output.ok) {
      expect(typeof (output.data as { output: unknown }).output).toBe('string');
    }

    /** 停止响应 */
    const stopped = await callRaw('ptyStop', { enabled: true, sessionId });
    expect(stopped.ok).toBe(true);
    if (stopped.ok) {
      expect((stopped.data as { session: { status: string } }).session.status).toBe('exited');
    }
  });
});
