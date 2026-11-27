import {
  BASH_SESSION_KEY,
  ENGINE_PROCESS_MARKER_KEY,
  ENGINE_PROCESS_MARKER_VALUE,
  ENGINE_RUNTIME_BUN,
  ENGINE_RUNTIME_KEY,
  ENGINE_RUNTIME_PYTHON,
  applyEngineProcessEnv,
  readBashSessionId,
  readEngineProcessMarker,
} from '../processEnvContract';

describe('processEnvContract', () => {
  it('写入的标记值与读取结果一致', () => {
    const env: NodeJS.ProcessEnv = {};
    applyEngineProcessEnv(env);
    expect(env[ENGINE_PROCESS_MARKER_KEY]).toBe(ENGINE_PROCESS_MARKER_VALUE);
    expect(env[ENGINE_RUNTIME_KEY]).toBe(ENGINE_RUNTIME_BUN);
    expect(readEngineProcessMarker(env)).toBe(true);
  });

  it('会话标识写入与返回同一环境对象', () => {
    const env: NodeJS.ProcessEnv = { FOO: 'bar' };
    const result = applyEngineProcessEnv(env, { runtime: ENGINE_RUNTIME_PYTHON, sessionId: 's-1' });
    expect(result).toBe(env);
    expect(env[ENGINE_RUNTIME_KEY]).toBe(ENGINE_RUNTIME_PYTHON);
    expect(env[BASH_SESSION_KEY]).toBe('s-1');
    expect(readBashSessionId(env)).toBe('s-1');
  });

  it('未写入时标记读取为假且空会话返回 undefined', () => {
    expect(readEngineProcessMarker({})).toBe(false);
    expect(readEngineProcessMarker({ [ENGINE_PROCESS_MARKER_KEY]: '0' })).toBe(false);
    expect(readBashSessionId({ [BASH_SESSION_KEY]: '' })).toBeUndefined();
  });

  it('已写入的标记随子进程环境继承', () => {
    const parent: NodeJS.ProcessEnv = {};
    applyEngineProcessEnv(parent, { sessionId: 's-2' });
    // info 子进程继承自父进程的副本
    const child: NodeJS.ProcessEnv = { ...parent };
    expect(readEngineProcessMarker(child)).toBe(true);
    expect(readBashSessionId(child)).toBe('s-2');
  });
});
