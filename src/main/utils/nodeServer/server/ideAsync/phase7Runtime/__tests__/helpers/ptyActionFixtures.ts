/**
 * PTY 动作测试夹具 — 提供注入伪后端的真实 PTY 宿主服务与动作表。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createTerminalPtyService,
  type TerminalPtyService,
} from '../../../../../../aiRuntime/ide/launch/terminalPtyServiceCore';
import type { TerminalProviderSpec } from '../../../../../../aiRuntime/ide/launch/terminalLaunchTypes';
import { FakePtyBackend } from '../../../../../../aiRuntime/ide/launch/__tests__/helpers/terminalPtyFixtures';
import { createLaunchPtyActions } from '../../launchPtyRuntime';
import type {
  Phase7DomainAction,
} from '../../types';

/** 测试提供方标识 */
export const PTY_TEST_PROVIDER = 'test-shell';

/** 测试归属标识 */
export const PTY_TEST_OWNER = 'pty-tester';

/** PTY 动作测试夹具 */
export interface PtyActionFixture {
  /** 临时根目录 */
  root: string;
  /** 工作目录 */
  workDir: string;
  /** 伪 PTY 后端 */
  backend: FakePtyBackend;
  /** PTY 宿主服务 */
  service: TerminalPtyService;
  /** 动作表 */
  actions: Record<string, Phase7DomainAction>;
  /** 空闲时钟毫秒值 */
  now: number;
  /** 释放资源 */
  cleanup: () => Promise<void>;
}

/** 创建 PTY 动作测试夹具 */
export function createPtyActionFixture(options: {
  maxSessions?: number;
  now?: number;
} = {}): PtyActionFixture {
  /** 临时根目录 */
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-pty-action-'));
  /** 工作目录 */
  const workDir = path.join(root, 'work');
  fs.mkdirSync(workDir);
  /** 测试提供方规格 */
  const spec: TerminalProviderSpec = {
    id: PTY_TEST_PROVIDER,
    platforms: ['win32', 'posix'],
    executables: [process.execPath],
    buildArgs: () => [],
  };
  /** 伪 PTY 后端 */
  const backend = new FakePtyBackend();
  /** 可控时钟值 */
  const clock = { value: options.now ?? 1_000 };
  /** PTY 宿主服务 */
  const service = createTerminalPtyService({
    cwd: workDir,
    specs: [spec],
    backend,
    maxSessions: options.maxSessions ?? 4,
    now: () => clock.value,
  });
  /** 动作表 */
  const actions = createLaunchPtyActions({
    getService: () => service,
    allowedProviders: [PTY_TEST_PROVIDER],
    maxSessions: options.maxSessions ?? 4,
    owner: PTY_TEST_OWNER,
  });
  return {
    root,
    workDir,
    backend,
    service,
    actions,
    get now() {
      return clock.value;
    },
    set now(value: number) {
      clock.value = value;
    },
    async cleanup(): Promise<void> {
      await service.cleanup();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/** 构造启动负载 */
export function buildStartPayload(
  fixture: PtyActionFixture,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    enabled: true,
    providerId: PTY_TEST_PROVIDER,
    cwd: fixture.workDir,
    allowedRoots: [fixture.root],
    owner: PTY_TEST_OWNER,
    sessionId: 'session-1',
    cols: 80,
    rows: 24,
    ...overrides,
  };
}

/** 调用动作并断言成功 */
export async function callPtyAction(
  fixture: PtyActionFixture,
  action: string,
  payload: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  /** 动作返回数据 */
  const data = await fixture.actions[action]({ payload });
  return data as Record<string, unknown>;
}

/** 调用动作并断言指定失败码 */
export async function expectPtyFailure(
  fixture: PtyActionFixture,
  action: string,
  payload: Record<string, unknown>,
  code: string,
): Promise<void> {
  /** 捕获的异常 */
  let caught: unknown;
  try {
    await fixture.actions[action]({ payload });
  } catch (error) {
    caught = error;
  }
  expect(caught).toMatchObject({ code });
}

/** 读取会话快照 */
export function readSession(data: Record<string, unknown>): Record<string, unknown> {
  return data.session as Record<string, unknown>;
}
