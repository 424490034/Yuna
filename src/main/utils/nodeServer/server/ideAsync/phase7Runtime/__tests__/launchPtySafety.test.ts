/**
 * 启动域 PTY 安全测试 — 默认关闭、目录与提供方约束、尺寸、归属、并发上限与关闭态。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  PTY_TEST_OWNER,
  buildStartPayload,
  callPtyAction,
  createPtyActionFixture,
  expectPtyFailure,
  type PtyActionFixture,
} from './helpers/ptyActionFixtures';

jest.setTimeout(15_000);

/** 当前测试夹具 */
let fixture: PtyActionFixture;

beforeEach(() => {
  fixture = createPtyActionFixture();
});

afterEach(async () => {
  await fixture.cleanup();
});

describe('launch 域 PTY 默认关闭', () => {
  it.each([
    ['ptyStart', {}],
    ['ptyWrite', { sessionId: 's1', data: 'x' }],
    ['ptyResize', { sessionId: 's1', cols: 80, rows: 24 }],
    ['ptyStop', { sessionId: 's1' }],
    ['ptyList', {}],
    ['ptyStatus', { sessionId: 's1' }],
    ['ptyOutput', { sessionId: 's1' }],
  ])('%s 未显式启用时返回 disabled', async (action, payload) => {
    await expectPtyFailure(fixture, action, payload, 'disabled');
  });

  it('enabled 非布尔值返回 invalid-payload', async () => {
    await expectPtyFailure(
      fixture,
      'ptyList',
      { enabled: 'yes' },
      'invalid-payload',
    );
  });
});

describe('launch 域 PTY 启动约束', () => {
  it('工作目录越出允许根时返回 denied', async () => {
    /** 允许根之外的目录 */
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-pty-outside-'));
    try {
      await expectPtyFailure(
        fixture,
        'ptyStart',
        buildStartPayload(fixture, { cwd: outside }),
        'denied',
      );
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('缺少工作目录或允许根时返回 invalid-payload', async () => {
    await expectPtyFailure(
      fixture,
      'ptyStart',
      { enabled: true, providerId: 'test-shell', cwd: fixture.workDir },
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyStart',
      { enabled: true, providerId: 'test-shell', allowedRoots: [fixture.root] },
      'invalid-payload',
    );
  });

  it('未在允许列表中的提供方返回 denied，非法字符返回 invalid-payload', async () => {
    await expectPtyFailure(
      fixture,
      'ptyStart',
      buildStartPayload(fixture, { providerId: 'unknown-shell' }),
      'denied',
    );
    await expectPtyFailure(
      fixture,
      'ptyStart',
      buildStartPayload(fixture, { providerId: 'bad shell' }),
      'invalid-payload',
    );
  });

  it('非法会话标识与尺寸返回 invalid-payload', async () => {
    await expectPtyFailure(
      fixture,
      'ptyStart',
      buildStartPayload(fixture, { sessionId: 'bad id' }),
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyStart',
      buildStartPayload(fixture, { cols: 0 }),
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyStart',
      buildStartPayload(fixture, { rows: 10_000 }),
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyStart',
      buildStartPayload(fixture, { owner: 'bad owner' }),
      'invalid-payload',
    );
  });

  it('超过并发上限返回 denied', async () => {
    await fixture.cleanup();
    fixture = createPtyActionFixture({ maxSessions: 1 });
    await callPtyAction(fixture, 'ptyStart', buildStartPayload(fixture, { sessionId: 's1' }));
    await expectPtyFailure(
      fixture,
      'ptyStart',
      buildStartPayload(fixture, { sessionId: 's2' }),
      'denied',
    );
  });

  it('归属不匹配的会话操作返回 denied', async () => {
    await callPtyAction(fixture, 'ptyStart', buildStartPayload(fixture));
    await expectPtyFailure(
      fixture,
      'ptyStatus',
      { enabled: true, owner: 'intruder', sessionId: 'session-1' },
      'denied',
    );
    await expectPtyFailure(
      fixture,
      'ptyWrite',
      { enabled: true, owner: 'intruder', sessionId: 'session-1', data: 'x' },
      'denied',
    );
    await expectPtyFailure(
      fixture,
      'ptyStop',
      { enabled: true, owner: 'intruder', sessionId: 'session-1' },
      'denied',
    );
  });

  it('列举仅返回当前归属的会话', async () => {
    await callPtyAction(fixture, 'ptyStart', buildStartPayload(fixture, { sessionId: 'mine' }));
    await callPtyAction(
      fixture,
      'ptyStart',
      buildStartPayload(fixture, { sessionId: 'other', owner: 'other-owner' }),
    );
    /** 当前归属列举数据 */
    const mine = await callPtyAction(fixture, 'ptyList', {
      enabled: true,
      owner: PTY_TEST_OWNER,
    });
    expect(mine.activeCount).toBe(1);
    /** 另一归属列举数据 */
    const other = await callPtyAction(fixture, 'ptyList', {
      enabled: true,
      owner: 'other-owner',
    });
    expect(other.activeCount).toBe(1);
    /** 未指定归属时按默认归属过滤 */
    const defaulted = await callPtyAction(fixture, 'ptyList', { enabled: true });
    expect(defaulted.activeCount).toBe(1);
  });

  it('服务关闭后启动返回 domain-error', async () => {
    await fixture.service.cleanup();
    await expectPtyFailure(
      fixture,
      'ptyStart',
      buildStartPayload(fixture, { sessionId: 'after-close' }),
      'domain-error',
    );
  });
});
