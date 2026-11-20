/**
 * 启动域 PTY 生命周期测试 — 启动、列举、状态、写入、读取、尺寸、停止与未知会话。
 */

import {
  buildStartPayload,
  callPtyAction,
  createPtyActionFixture,
  expectPtyFailure,
  readSession,
  type PtyActionFixture,
} from './helpers/ptyActionFixtures';
import { PTY_WRITE_MAX_BYTES } from '../launchPtyInput';

jest.setTimeout(15_000);

/** 当前测试夹具 */
let fixture: PtyActionFixture;

beforeEach(() => {
  fixture = createPtyActionFixture();
});

afterEach(async () => {
  await fixture.cleanup();
});

describe('launch 域 PTY 生命周期', () => {
  it('启动后列举、状态、写入、读取、调整尺寸并停止', async () => {
    /** 启动数据 */
    const started = await callPtyAction(fixture, 'ptyStart', buildStartPayload(fixture));
    expect(readSession(started)).toMatchObject({
      sessionId: 'session-1',
      providerId: 'test-shell',
      ownerId: 'pty-tester',
      status: 'running',
      cols: 80,
      rows: 24,
    });

    /** 列举数据 */
    const listed = await callPtyAction(fixture, 'ptyList', {
      enabled: true,
      owner: 'pty-tester',
    });
    expect(listed.activeCount).toBe(1);
    expect(listed.action).toBe('ptyList');

    /** 状态数据 */
    const status = await callPtyAction(fixture, 'ptyStatus', {
      enabled: true,
      sessionId: 'session-1',
      owner: 'pty-tester',
    });
    expect(readSession(status)).toMatchObject({ sessionId: 'session-1', status: 'running' });

    /** 写入数据 */
    const written = await callPtyAction(fixture, 'ptyWrite', {
      enabled: true,
      sessionId: 'session-1',
      owner: 'pty-tester',
      data: 'ls\r',
    });
    expect(written.writtenBytes).toBe(3);
    expect(fixture.backend.requireProcess(0).written).toEqual(['ls\r']);

    /** 后端输出进程 */
    const process = fixture.backend.requireProcess(0);
    process.emitData('hello pty output');

    /** 输出数据 */
    const output = await callPtyAction(fixture, 'ptyOutput', {
      enabled: true,
      sessionId: 'session-1',
      owner: 'pty-tester',
      maxChars: 6,
    });
    expect(output.output).toBe('output');
    expect(output.truncated).toBe(true);
    expect(output.totalChars).toBe(16);

    /** 完整输出数据 */
    const fullOutput = await callPtyAction(fixture, 'ptyOutput', {
      enabled: true,
      sessionId: 'session-1',
      owner: 'pty-tester',
    });
    expect(fullOutput.output).toBe('hello pty output');
    expect(fullOutput.truncated).toBe(false);

    /** 尺寸数据 */
    const resized = await callPtyAction(fixture, 'ptyResize', {
      enabled: true,
      sessionId: 'session-1',
      owner: 'pty-tester',
      cols: 100,
      rows: 40,
    });
    expect(readSession(resized)).toMatchObject({ cols: 100, rows: 40 });
    expect(process.resized).toEqual([{ cols: 100, rows: 40 }]);

    /** 停止数据 */
    const stopped = await callPtyAction(fixture, 'ptyStop', {
      enabled: true,
      sessionId: 'session-1',
      owner: 'pty-tester',
    });
    expect(readSession(stopped)).toMatchObject({ sessionId: 'session-1', status: 'exited' });
    expect(fixture.service.list()).toHaveLength(0);

    /** 停止后状态数据 */
    const exited = await callPtyAction(fixture, 'ptyStatus', {
      enabled: true,
      sessionId: 'session-1',
      owner: 'pty-tester',
    });
    expect(readSession(exited)).toMatchObject({ sessionId: 'session-1', status: 'exited' });
  });

  it('重复会话标识返回 invalid-payload 且不新建进程', async () => {
    await callPtyAction(fixture, 'ptyStart', buildStartPayload(fixture));
    await expectPtyFailure(
      fixture,
      'ptyStart',
      buildStartPayload(fixture),
      'invalid-payload',
    );
    expect(fixture.backend.processes).toHaveLength(1);
  });

  it('缺少会话标识的相关动作返回 invalid-payload', async () => {
    await callPtyAction(fixture, 'ptyStart', buildStartPayload(fixture));
    await expectPtyFailure(
      fixture,
      'ptyWrite',
      { enabled: true, owner: 'pty-tester', data: 'x' },
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyResize',
      { enabled: true, owner: 'pty-tester', cols: 80, rows: 24 },
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyStop',
      { enabled: true, owner: 'pty-tester' },
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyStatus',
      { enabled: true, owner: 'pty-tester' },
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyOutput',
      { enabled: true, owner: 'pty-tester' },
      'invalid-payload',
    );
  });

  it('未知会话的状态、写入、读取、尺寸与停止均返回 invalid-payload', async () => {
    await expectPtyFailure(
      fixture,
      'ptyStatus',
      { enabled: true, owner: 'pty-tester', sessionId: 'ghost' },
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyWrite',
      { enabled: true, owner: 'pty-tester', sessionId: 'ghost', data: 'x' },
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyOutput',
      { enabled: true, owner: 'pty-tester', sessionId: 'ghost' },
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyResize',
      { enabled: true, owner: 'pty-tester', sessionId: 'ghost', cols: 80, rows: 24 },
      'invalid-payload',
    );
    await expectPtyFailure(
      fixture,
      'ptyStop',
      { enabled: true, owner: 'pty-tester', sessionId: 'ghost' },
      'invalid-payload',
    );
  });

  it('停止后写入返回 invalid-payload 且不再转发', async () => {
    await callPtyAction(fixture, 'ptyStart', buildStartPayload(fixture));
    await callPtyAction(fixture, 'ptyStop', {
      enabled: true,
      sessionId: 'session-1',
      owner: 'pty-tester',
    });
    await expectPtyFailure(
      fixture,
      'ptyWrite',
      { enabled: true, owner: 'pty-tester', sessionId: 'session-1', data: 'x' },
      'invalid-payload',
    );
    expect(fixture.backend.requireProcess(0).written).toEqual([]);
  });

  it('写入超限返回 denied 且不触达后端', async () => {
    await callPtyAction(fixture, 'ptyStart', buildStartPayload(fixture));
    await expectPtyFailure(
      fixture,
      'ptyWrite',
      {
        enabled: true,
        owner: 'pty-tester',
        sessionId: 'session-1',
        data: 'x'.repeat(PTY_WRITE_MAX_BYTES + 1),
      },
      'denied',
    );
    expect(fixture.backend.requireProcess(0).written).toEqual([]);
  });
});
