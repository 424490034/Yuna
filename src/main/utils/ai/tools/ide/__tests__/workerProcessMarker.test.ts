import {
  ENGINE_PROCESS_MARKER_KEY,
  ENGINE_PROCESS_MARKER_VALUE,
  ENGINE_RUNTIME_BUN,
  ENGINE_RUNTIME_KEY,
  readEngineProcessMarker,
} from '../../../../aiRuntime/securityCore/processEnvContract';
import { buildWorkerEnv } from '../clientTypes';

describe('buildWorkerEnv 引擎进程标记', () => {
  it('写入业务中立的进程标记与运行时', () => {
    const env = buildWorkerEnv();
    expect(env[ENGINE_PROCESS_MARKER_KEY]).toBe(ENGINE_PROCESS_MARKER_VALUE);
    expect(env[ENGINE_RUNTIME_KEY]).toBe(ENGINE_RUNTIME_BUN);
    expect(readEngineProcessMarker(env)).toBe(true);
  });

  it('新增标记不影响既有会话环境透传', () => {
    const env = buildWorkerEnv({ enabled: false, requestTimeout: 10 }, 'D:/user-data');
    expect(env.YUNA_LSP_OVERRIDES).toBe('{"enabled":false,"requestTimeout":10}');
    expect(env.YUNA_USER_DATA_DIR).toBe('D:/user-data');
    expect(readEngineProcessMarker(env)).toBe(true);
  });
});
