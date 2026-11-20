/**
 * @jest-environment node
 */
// info L11 连接/诊断错误归因与脱敏单测
import {
  classifyConnectionError,
  redactConnectionErrorText,
} from '../connectionErrorClassifyCore';
import {
  readConnectionObservabilitySnapshot,
  recordConnectionDegradation,
  recordConnectionFailure,
  recordConnectionRecovery,
  resetConnectionObservability,
} from '../connectionObservabilityCore';

/** 带 code 的错误 */
function codedError(code: string, message: string): Error {
  const error = new Error(message) as Error & { code?: string };
  error.code = code;
  return error;
}

describe('classifyConnectionError', () => {
  it('按错误码归因', () => {
    expect(classifyConnectionError({ surface: 'lsp', error: codedError('ENOENT', 'spawn x') }))
      .toMatchObject({ kind: 'spawn-missing', reconnectable: false, degraded: true, code: 'ENOENT' });
    expect(classifyConnectionError({ surface: 'ssh', error: codedError('EACCES', 'denied') }))
      .toMatchObject({ kind: 'permission-denied', reconnectable: false, degraded: true });
    expect(classifyConnectionError({ surface: 'dap', error: codedError('ECONNREFUSED', 'refused') }))
      .toMatchObject({ kind: 'network', reconnectable: true, degraded: false });
  });

  it('按文案归因授权/超时/协议/崩溃', () => {
    expect(
      classifyConnectionError({ surface: 'ssh', error: new Error('Permission denied (publickey).') }).kind,
    ).toBe('auth');
    expect(
      classifyConnectionError({ surface: 'lsp', error: new Error('request timed out after 30s') }).kind,
    ).toBe('timeout');
    expect(
      classifyConnectionError({ surface: 'lsp', error: new Error('JSON-RPC parse error') }).kind,
    ).toBe('protocol');
    expect(
      classifyConnectionError({ surface: 'dap', error: new Error('适配器在回连前退出（code 1）') }).kind,
    ).toBe('crash');
  });

  it('取消不重连不降级，未知错误保守归因', () => {
    const aborted = new Error('aborted');
    aborted.name = 'AbortError';
    expect(classifyConnectionError({ surface: 'dap', error: aborted })).toMatchObject({
      kind: 'cancelled',
      reconnectable: false,
      degraded: false,
    });
    expect(classifyConnectionError({ surface: 'lsp', error: new Error('boom') }).kind).toBe('unknown');
  });
});

describe('redactConnectionErrorText', () => {
  it('脱敏授权头、口令键值、URI userinfo 与私钥块', () => {
    const raw = [
      'Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz',
      'password="hunter2"',
      'ssh://deploy:s3cret@example.com:22',
      '-----BEGIN OPENSSH PRIVATE KEY-----',
      'AAAA',
      '-----END OPENSSH PRIVATE KEY-----',
    ].join('\n');
    const text = redactConnectionErrorText(raw);
    expect(text).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('s3cret');
    expect(text).not.toContain('AAAA');
    expect(text.toLowerCase()).toContain('authorization: ***');
    expect(text).toContain('ssh://deploy:***@example.com:22');
  });

  it('摘要有界且去控制字符', () => {
    const text = redactConnectionErrorText('x'.repeat(1000), 50);
    expect(text.length).toBeLessThanOrEqual(50);
    expect(redactConnectionErrorText('a\u0000b\nc')).toBe('a b c');
  });
});

describe('连接观测窗口', () => {
  beforeEach(() => {
    resetConnectionObservability();
  });

  it('按表面/类别计数并记录最近失败', () => {
    recordConnectionFailure({ surface: 'lsp', error: codedError('ENOENT', 'missing'), stage: 'spawn' });
    recordConnectionFailure({ surface: 'ssh', error: new Error('timed out'), stage: 'connect' });
    recordConnectionFailure({ surface: 'dap', error: codedError('ECONNRESET', 'reset') });
    const snapshot = readConnectionObservabilitySnapshot();
    expect(snapshot.failures).toBe(3);
    expect(snapshot.failuresBySurface).toEqual({ lsp: 1, ssh: 1, dap: 1 });
    expect(snapshot.failuresByKind).toMatchObject({
      'lsp/spawn-missing': 1,
      'ssh/timeout': 1,
      'dap/network': 1,
    });
    expect(snapshot.lastFailure).toMatchObject({ surface: 'dap', kind: 'network', code: 'ECONNRESET' });
    // info 快照不携带错误原文与凭据
    expect(JSON.stringify(snapshot)).not.toContain('reset');
  });

  it('重连成功与降级分别计数', () => {
    recordConnectionFailure({ surface: 'lsp', error: new Error('spawn fail') });
    recordConnectionRecovery({ surface: 'lsp' });
    recordConnectionDegradation({ surface: 'ssh', reason: 'missing-ssh-binary' });
    const snapshot = readConnectionObservabilitySnapshot();
    expect(snapshot.recoveriesBySurface.lsp).toBe(1);
    expect(snapshot.degradationsBySurface.ssh).toBe(1);
    expect(snapshot.failures).toBe(1);
  });

  it('样本窗口有界', () => {
    for (let index = 0; index < 620; index += 1) {
      recordConnectionFailure({ surface: 'dap', error: new Error('boom') });
    }
    expect(readConnectionObservabilitySnapshot().failures).toBe(500);
  });
});
