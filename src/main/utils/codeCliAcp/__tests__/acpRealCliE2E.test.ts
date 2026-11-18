/**
 * 真实外部 CLI 宿主验收：无注入 IO，直接 spawn 本机 ACP CLI
 *
 * 默认执行 initialize + session/new + close；设置
 * YUNA_ACP_REAL_PROMPT=1 时再跑一轮真实 prompt（会调用模型，可能产生用量）。
 * 本机无可用 CLI 时显式 skipped，不以注入桩替代。
 *
 * @jest-environment node
 */

import { spawnSync } from 'node:child_process';
import os from 'node:os';
import type { CliSpawnSpec, NormalizedAcpUpdate } from '../../../../shared/types/codeCliAcp';
import { createAcpConnection } from '../connection';
import { createCliDialect } from '../dialect';
import { normalizeSessionUpdate } from '../normalize';

/** 探测本机 ACP CLI（优先 opencode acp） */
function resolveRealCli(): CliSpawnSpec | null {
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['opencode'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  if (probe.status !== 0) {
    return null;
  }
  if (process.platform === 'win32') {
    // info Windows 的 opencode 是 cmd shim，经 cmd.exe 启动真实进程
    return { command: 'cmd.exe', args: ['/c', 'opencode', 'acp'], env: {}, cwd: process.cwd() };
  }
  return { command: 'opencode', args: ['acp'], env: {}, cwd: process.cwd() };
}

/** 本机可用的真实 CLI 规格 */
const realCli = resolveRealCli();

/** 是否额外执行真实 prompt（默认关闭，避免无意产生模型调用） */
const runPrompt = process.env.YUNA_ACP_REAL_PROMPT === '1';

(realCli ? describe : describe.skip)('真实外部 CLI 宿主', () => {
  it('initialize + session/new + session/close 全链路', async () => {
    const updates: NormalizedAcpUpdate[] = [];
    const conn = createAcpConnection({
      cliId: 'opencode',
      spec: realCli as CliSpawnSpec,
      handshakeTimeoutMs: 30_000,
      dialect: createCliDialect(),
      normalize: normalizeSessionUpdate,
      events: {
        onUpdate: (update) => updates.push(update),
        onPermissionRequest: () => undefined,
        onExit: () => undefined,
        onStderr: () => undefined,
      },
    });
    try {
      const init = await conn.initialize();
      expect(init.protocolVersion).toBeGreaterThan(0);

      const session = await conn.newSession(process.cwd());
      expect(session.acpSessionId.length).toBeGreaterThan(0);

      if (runPrompt) {
        const result = await conn.sendPrompt('real-e2e', [
          { type: 'text', text: 'Reply with exactly: OK' },
        ]);
        expect(typeof result.stopReason).toBe('string');
        expect(result.stopReason.length).toBeGreaterThan(0);
        expect(updates.length).toBeGreaterThan(0);
      }

      await conn.closeSession(session.acpSessionId);
    } finally {
      await conn.kill();
    }
  }, 120_000);
});

describe('真实外部 CLI 环境', () => {
  it('记录可用性或明确 skipped 条件', () => {
    if (!realCli) {
      console.info('[acp-real-e2e] skipped: 本机无 opencode CLI');
      expect(realCli).toBeNull();
      return;
    }
    console.info(
      `[acp-real-e2e] available: ${realCli.command} ${realCli.args.join(' ')} (host=${os.platform()}, prompt=${runPrompt})`,
    );
    expect(realCli).not.toBeNull();
  });
});
