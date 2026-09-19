// info ompConfig 单测：模式解析（env 覆盖优先 / electron-store 持久值 / 默认 legacy）
// info electron-store 经 jest moduleNameMapper 走 mock（内存 Map）

import { getAiToolsMode, setAiToolsMode } from '../ompConfig';

/** env 覆盖键名 */
const ENV_KEY = 'YUAN_AI_TOOLS_MODE';

describe('ompConfig', () => {
  beforeEach(() => {
    delete process.env[ENV_KEY];
  });

  afterEach(() => {
    delete process.env[ENV_KEY];
  });

  it('未设置任何值时默认 legacy', () => {
    expect(getAiToolsMode()).toBe('legacy');
  });

  it('setAiToolsMode 写入 store 后可读回', () => {
    setAiToolsMode('omp');
    expect(getAiToolsMode()).toBe('omp');
    setAiToolsMode('legacy');
    expect(getAiToolsMode()).toBe('legacy');
  });

  it('合法 env 值覆盖 store 持久值', () => {
    setAiToolsMode('omp');
    process.env[ENV_KEY] = 'legacy';
    expect(getAiToolsMode()).toBe('legacy');
  });

  it('非法 env 值被忽略，回落 store 持久值', () => {
    setAiToolsMode('omp');
    process.env[ENV_KEY] = 'bogus';
    expect(getAiToolsMode()).toBe('omp');
  });
});
