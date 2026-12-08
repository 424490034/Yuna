/**
 * 本地模型 FFmpeg 运行时启动恢复单测。
 * @jest-environment node
 */

jest.mock('../../aiRuntime/inference/localModelPaths', () => ({
  FFMPEG_RUNTIME_DIR: '/models/ffmpeg',
}));

jest.mock('../ffmpegResolver', () => ({
  setLocalModelFfmpegRoot: jest.fn(),
}));

jest.mock('../ffmpegRuntimeApply', () => ({
  applyFfmpegRuntimePaths: jest.fn(() => ({
    ffmpegPath: '/models/ffmpeg/v1/bin/ffmpeg.exe',
    ffprobePath: '/models/ffmpeg/v1/bin/ffprobe.exe',
  })),
}));

import { applyLocalModelFfmpegRuntime } from '../ffmpegLocalModelRuntime';
import { setLocalModelFfmpegRoot } from '../ffmpegResolver';
import { applyFfmpegRuntimePaths } from '../ffmpegRuntimeApply';

describe('applyLocalModelFfmpegRuntime', () => {
  it('先登记本地模型根再刷新全局运行时路径', () => {
    const applied = applyLocalModelFfmpegRuntime();

    expect(setLocalModelFfmpegRoot).toHaveBeenCalledWith('/models/ffmpeg');
    expect(applyFfmpegRuntimePaths).toHaveBeenCalled();
    expect(
      (setLocalModelFfmpegRoot as jest.Mock).mock.invocationCallOrder[0],
    ).toBeLessThan(
      (applyFfmpegRuntimePaths as jest.Mock).mock.invocationCallOrder[0],
    );
    expect(applied).toEqual({
      ffmpegPath: '/models/ffmpeg/v1/bin/ffmpeg.exe',
      ffprobePath: '/models/ffmpeg/v1/bin/ffprobe.exe',
    });
  });
});
