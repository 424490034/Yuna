import path from 'node:path';

import {
  resolveEngineRelayRegistryFile,
  resolveEngineRelayStagingDir,
} from '../browserRelayServer';

describe('resolveEngineRelayStagingDir', () => {
  it('隔离 relay 自更新目录与 Yuna 扩展安装目录', () => {
    const userData = 'C:\\user-data';
    const staging = resolveEngineRelayStagingDir(userData);

    expect(staging).toBe(path.join(userData, 'browser-relay', 'engine-staging'));
    // info 不能与 Yuna 扩展安装目录重合，避免引擎自更新写坏 omp 原生扩展或 Yuna 扩展
    expect(staging).not.toBe(path.join(userData, 'browser-relay', 'extension'));
  });
});

describe('resolveEngineRelayRegistryFile', () => {
  it('安装注册表落在隔离 staging 目录内', () => {
    const userData = 'C:\\user-data';
    const registry = resolveEngineRelayRegistryFile(userData);

    expect(registry).toBe(path.join(userData, 'browser-relay', 'engine-staging', 'installs.json'));
  });
});
});
