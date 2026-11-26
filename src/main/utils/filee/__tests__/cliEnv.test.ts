// info filee CLI 环境注入测试：可用 ffmpeg 目录需前置到 PATH 且不重复
import path from 'node:path';

import { resolveFfmpegRuntime } from '../../node/ffmpegResolver';
import { buildFileeCliEnv } from '../cliEnv';

jest.mock('../../node/ffmpegResolver', () => ({
  resolveFfmpegRuntime: jest.fn(),
}));

jest.mock('../../aiRuntime/core/downloadProxyStore', () => ({
  resolveDownloadProxyEnvOverrides: jest.fn(() => ({})),
}));

/** 解析函数替身 */
const runtimeMock = resolveFfmpegRuntime as jest.MockedFunction<typeof resolveFfmpegRuntime>;

/** 构造运行时结果 */
function runtimeWith(ffmpegPath: string | null) {
  return { ffmpegPath, ffprobePath: null, available: ffmpegPath !== null, source: 'local-model' as const };
}

/** 读取环境中的 PATH（兼容 Windows 的 Path 键） */
function readPath(env: NodeJS.ProcessEnv): string {
  return env.PATH ?? env.Path ?? '';
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('buildFileeCliEnv', () => {
  it('把 ffmpeg 所在目录前置到 PATH', () => {
    runtimeMock.mockReturnValue(runtimeWith('/opt/ffmpeg/bin/ffmpeg'));
    const env = buildFileeCliEnv();
    const parts = readPath(env).split(path.delimiter);
    expect(parts[0]).toBe(path.dirname('/opt/ffmpeg/bin/ffmpeg'));
  });

  it('目录已在 PATH 中时不重复追加', () => {
    const dir = path.dirname('/opt/ffmpeg/bin/ffmpeg');
    runtimeMock.mockReturnValue(runtimeWith('/opt/ffmpeg/bin/ffmpeg'));
    const previous = process.env;
    const key = previous.PATH !== undefined || !('Path' in previous) ? 'PATH' : 'Path';
    process.env = { ...previous, [key]: [dir, '/usr/bin'].join(path.delimiter) };
    try {
      const env = buildFileeCliEnv();
      const parts = readPath(env).split(path.delimiter);
      expect(parts.filter((part) => part === dir)).toHaveLength(1);
    } finally {
      process.env = previous;
    }
  });

  it('没有可用 ffmpeg 时保持原环境', () => {
    runtimeMock.mockReturnValue(runtimeWith(null));
    const env = buildFileeCliEnv();
    expect(readPath(env)).toBe(readPath(process.env));
  });
});
