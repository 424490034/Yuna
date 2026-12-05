// info 系统 PATH 探测缓存 / TTL 行为测试

jest.mock('../../../logger', () => ({ aiLogger: { warn: jest.fn() } }));
jest.mock('../../../binary/binaryEnv', () => ({ getRuntimeBinDir: () => '/own/bin' }));
jest.mock('../../../shellEnv', () => ({
  getShellEnv: jest.fn(async () => ({ PATH: '/usr/bin' })),
  refreshShellEnv: jest.fn(async () => ({ PATH: '/usr/bin' })),
  findCommandInShellEnv: jest.fn(async () => null),
}));

import { refreshShellEnv, findCommandInShellEnv } from '../../../shellEnv';
import {
  clearSystemProbeCache,
  probeSystemExecutable,
  refreshSystemProbe,
} from '../systemProbe';

// info 断言用的 mock 句柄
const refreshShellEnvMock = refreshShellEnv as unknown as jest.Mock;
const findCommandMock = findCommandInShellEnv as unknown as jest.Mock;

describe('systemProbe', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearSystemProbeCache();
    findCommandMock.mockResolvedValue(null);
    refreshShellEnvMock.mockResolvedValue({ PATH: '/usr/bin' });
  });

  it('TTL 内重复 refreshSystemProbe 只刷新一次 shell 环境', async () => {
    await refreshSystemProbe();
    await refreshSystemProbe();
    expect(refreshShellEnvMock).toHaveBeenCalledTimes(1);
  });

  it('force 绕过 TTL 强制刷新', async () => {
    await refreshSystemProbe();
    await refreshSystemProbe({ force: true });
    expect(refreshShellEnvMock).toHaveBeenCalledTimes(2);
  });

  it('probeSystemExecutable 命中缓存不重复查找命令', async () => {
    findCommandMock.mockResolvedValue('/usr/bin/claude');
    expect(await probeSystemExecutable('claude')).toBe('/usr/bin/claude');
    expect(await probeSystemExecutable('claude')).toBe('/usr/bin/claude');
    expect(findCommandMock).toHaveBeenCalledTimes(1);
  });
});
