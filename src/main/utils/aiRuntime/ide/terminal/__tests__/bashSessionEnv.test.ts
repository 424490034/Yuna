import {
  BASH_SESSION_KEY,
  ENGINE_PROCESS_MARKER_KEY,
  ENGINE_PROCESS_MARKER_VALUE,
  ENGINE_RUNTIME_BUN,
  ENGINE_RUNTIME_KEY,
} from '../../../securityCore/processEnvContract';
import { buildNonInteractiveEnv } from '../nonInteractiveEnvCore';

describe('buildNonInteractiveEnv 引擎标记与会话环境', () => {
  it('智能体命令写入引擎标记与运行时', () => {
    const env = buildNonInteractiveEnv({ baseEnv: {}, platform: 'linux', engineMarker: true });
    expect(env[ENGINE_PROCESS_MARKER_KEY]).toBe(ENGINE_PROCESS_MARKER_VALUE);
    expect(env[ENGINE_RUNTIME_KEY]).toBe(ENGINE_RUNTIME_BUN);
  });

  it('会话标识写入并覆盖同名显式覆盖项', () => {
    const env = buildNonInteractiveEnv({
      baseEnv: { [BASH_SESSION_KEY]: 'old' },
      overrides: { [BASH_SESSION_KEY]: 'override' },
      platform: 'linux',
      engineMarker: true,
      sessionId: 'session-1',
    });
    expect(env[BASH_SESSION_KEY]).toBe('session-1');
  });

  it('未传会话标识时保留继承值，用户终端命令不打引擎标记', () => {
    const inherited = buildNonInteractiveEnv({
      baseEnv: { [BASH_SESSION_KEY]: 'inherit' },
      platform: 'linux',
      engineMarker: true,
    });
    expect(inherited[BASH_SESSION_KEY]).toBe('inherit');

    const userTerminal = buildNonInteractiveEnv({ baseEnv: {}, platform: 'linux' });
    expect(userTerminal[ENGINE_PROCESS_MARKER_KEY]).toBeUndefined();
  });
});
