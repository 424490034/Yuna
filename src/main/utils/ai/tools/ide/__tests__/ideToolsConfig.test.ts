// info ideToolsConfig 测试：推测执行设置读写与环境变量覆盖（文件工具模式已固定为 IDE 原生）

import {
  getSpeculativeExecutionSettings,
  setSpeculativeExecutionSettings,
} from '../ideToolsConfig';

/** 推测执行环境变量键 */
const ENV_KEY = 'YUAN_SPECULATIVE_READ';

describe('ideToolsConfig 推测执行设置', () => {
  beforeEach(() => {
    delete process.env[ENV_KEY];
    setSpeculativeExecutionSettings({ enabled: false, maxInFlight: 2 });
  });

  afterEach(() => {
    delete process.env[ENV_KEY];
  });

  it('默认关闭且并发上限为 2', () => {
    expect(getSpeculativeExecutionSettings()).toEqual({ enabled: false, maxInFlight: 2 });
  });

  it('写入后可读回，并将并发上限钳制到 1-4', () => {
    setSpeculativeExecutionSettings({ enabled: true, maxInFlight: 9 });
    expect(getSpeculativeExecutionSettings()).toEqual({ enabled: true, maxInFlight: 4 });
    setSpeculativeExecutionSettings({ maxInFlight: 0 });
    expect(getSpeculativeExecutionSettings().maxInFlight).toBe(1);
  });

  it('环境变量覆盖 store 开关', () => {
    setSpeculativeExecutionSettings({ enabled: false });
    process.env[ENV_KEY] = '1';
    expect(getSpeculativeExecutionSettings().enabled).toBe(true);
    process.env[ENV_KEY] = '0';
    expect(getSpeculativeExecutionSettings().enabled).toBe(false);
  });
});
