// info ideToolsConfig 单测：模式解析（env 覆盖优先 / electron-store 持久值 / 默认 IDE）
// info electron-store 经 jest moduleNameMapper 走 mock（内存 Map）

import { getAiToolsMode, setAiToolsMode } from '../ideToolsConfig';

/** env 覆盖键名 */
const ENV_KEY = 'YUAN_AI_TOOLS_MODE';

describe('ideToolsConfig', () => {
  beforeEach(() => {
    delete process.env[ENV_KEY];
  });

  afterEach(() => {
    delete process.env[ENV_KEY];
  });

  it('未设置任何值时默认 IDE', () => {
    expect(getAiToolsMode()).toBe('ide');
  });

  it('setAiToolsMode 写入 store 后可读回', () => {
    setAiToolsMode('legacy');
    expect(getAiToolsMode()).toBe('legacy');
    setAiToolsMode('ide');
    expect(getAiToolsMode()).toBe('ide');
  });

  it('合法 env 值覆盖 store 持久值', () => {
    setAiToolsMode('ide');
    process.env[ENV_KEY] = 'legacy';
    expect(getAiToolsMode()).toBe('legacy');
  });

  it('非法 env 值被忽略，回落 store 持久值', () => {
    setAiToolsMode('ide');
    process.env[ENV_KEY] = 'bogus';
    expect(getAiToolsMode()).toBe('ide');
  });

  it('历史别名归一为 ide（向后兼容）', () => {
    process.env[ENV_KEY] = 'omp';
    expect(getAiToolsMode()).toBe('ide');
  });
});
