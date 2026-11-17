import path from 'node:path';

import { resolveEngineRelayStagingDir } from '../browserRelayServer';

describe('resolveEngineRelayStagingDir', () => {
  it('引擎 relay 自更新目录与 Yuna 扩展安装目录隔离', () => {
    const userData = 'C:\\user-data';
    const staging = resolveEngineRelayStagingDir(userData);

    expect(staging).toBe(path.join(userData, 'browser-relay', 'engine-staging'));
    // info 不得落在 Yuna 扩展安装目录，避免引擎写入 omp 原生扩展覆盖 Yuna 扩展
    expect(staging).not.toBe(path.join(userData, 'browser-relay', 'extension'));
  });
});
