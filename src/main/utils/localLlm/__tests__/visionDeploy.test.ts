/**
 * 视觉模型配对与视频抽帧纯逻辑测试。
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeSampleTimes,
  extractVideoFrames,
  findWinGetFfmpegExe,
  formatFrameTime,
  parseFfmpegDuration,
  selectVisionFilePair,
} from '../visionDeploy';

describe('selectVisionFilePair', () => {
  it('优先选主权重 Q4_K_M 与配套 mmproj f16，避开把 mmproj 当主模型', () => {
    const pair = selectVisionFilePair([
      { name: 'mmproj-Model-f16.gguf', sizeBytes: 100 },
      { name: 'Model-Q8_0.gguf', sizeBytes: 200 },
      { name: 'Model-Q4_K_M.gguf', sizeBytes: 150 },
      { name: 'mmproj-Model-Q8_0.gguf', sizeBytes: 80 },
      { name: 'README.md', sizeBytes: 10 },
    ]);
    expect(pair.main?.name).toBe('Model-Q4_K_M.gguf');
    expect(pair.mmproj?.name).toBe('mmproj-Model-f16.gguf');
  });

  it('没有 mmproj 时返回 null 供调用方拒绝一键部署', () => {
    const pair = selectVisionFilePair([{ name: 'Only-Q4_K_M.gguf', sizeBytes: 10 }]);
    expect(pair.main?.name).toBe('Only-Q4_K_M.gguf');
    expect(pair.mmproj).toBeNull();
  });
});

describe('视频时长与采样时间计算', () => {
  it('解析 Duration 文本并均匀计算采样点', () => {
    expect(parseFfmpegDuration('Input #0\n  Duration: 00:01:30.50, start: 0.000')).toBe(90.5);
    expect(parseFfmpegDuration('no duration')).toBe(0);
    expect(formatFrameTime(65.9)).toBe('01:05');
    const times = computeSampleTimes(100, 4);
    expect(times).toEqual([12.5, 37.5, 62.5, 87.5]);
  });

  it('extractVideoFrames 校验扩展名、调用 ffmpeg 抽帧并清理临时文件', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'vision-test-src-'));
    try {
      const v = path.join(tmp, 'clip.mp4');
      await fs.writeFile(v, 'fake');
      const fakeExec = async (_cmd: string, args: string[]): Promise<{ stdout: string; stderr: string }> => {
        if (args[0] === '-hide_banner') {
          const err = Object.assign(new Error('exit 1'), { stderrText: 'Duration: 00:00:10.00' });
          throw err;
        }
        // 抽帧参数：把输出 jpg 写入伪造内容
        const out = args[args.length - 1];
        await fs.writeFile(out, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
        return { stdout: '', stderr: '' };
      };
      const tmpBefore = (await fs.readdir(os.tmpdir())).filter((n) => n.startsWith('local-vision-')).length;
      const res = await extractVideoFrames({ videoPath: v, frameCount: 3, ffmpegPath: 'ffmpeg', exec: fakeExec });
      const tmpAfter = (await fs.readdir(os.tmpdir())).filter((n) => n.startsWith('local-vision-')).length;
      expect(tmpAfter).toBe(tmpBefore);
      expect(res.durationSec).toBe(10);
      expect(res.frames.length).toBe(3);
      expect(res.frames[0].dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
      expect(res.frames[0].timeLabel).toBe('00:01');

      await expect(
        extractVideoFrames({ videoPath: path.join(tmp, 'bad.exe'), frameCount: 2, ffmpegPath: 'ffmpeg', exec: fakeExec }),
      ).rejects.toThrow('unsupported_video_extension');

      // 所有帧都 ENOENT 时错误信息带真实原因而非静默吞掉
      const enoentExec = async (_cmd: string, args: string[]): Promise<{ stdout: string; stderr: string }> => {
        if (args[0] === '-hide_banner') {
          throw Object.assign(new Error('exit 1'), { stderrText: 'Duration: 00:00:05.00' });
        }
        throw Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' });
      };
      await expect(
        extractVideoFrames({ videoPath: v, frameCount: 2, ffmpegPath: 'missing-ffmpeg', exec: enoentExec }),
      ).rejects.toThrow(/ENOENT/);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

describe('findWinGetFfmpegExe', () => {
  it('在 WinGet 包目录的子目录 bin 中找到 ffmpeg.exe', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'winget-test-'));
    try {
      const binDir = path.join(tmp, 'Microsoft', 'WinGet', 'Packages', 'Gyan.FFmpeg_Test', 'ffmpeg-8-bin', 'bin');
      await fs.mkdir(binDir, { recursive: true });
      const exe = path.join(binDir, 'ffmpeg.exe');
      await fs.writeFile(exe, 'x');
      expect(findWinGetFfmpegExe(tmp)).toBe(exe);
      expect(findWinGetFfmpegExe(path.join(tmp, 'nonexistent'))).toBeNull();
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

import { resolveVisionFfmpegExe } from '../visionDeploy';
describe('resolveVisionFfmpegExe 系统 PATH 查找', () => {
  it('环境变量未配置时可从系统 PATH 目录找到 ffmpeg', () => {
    const win = process.platform === 'win32';
    const sep = win ? String.fromCharCode(92) : '/';
    const dir = win ? ['C:', 'fake-ff', 'bin'].join(sep) : '/fake-ff/bin';
    const expected = (win ? dir + sep : dir + '/') + 'ffmpeg' + (win ? '.exe' : '');
    const found = resolveVisionFfmpegExe({
      env: { PATH: dir },
      platform: process.platform,
      localAppData: '/nonexistent-localappdata',
      exists: (p) => p === expected,
    });
    expect(found).toBe(expected);
  });
  it('环境变量指定路径优先于 PATH', () => {
    const found = resolveVisionFfmpegExe({ env: { FFMPEG_PATH: '/custom/ff', PATH: '/other' }, platform: 'linux', exists: (p) => p === '/custom/ff' || p === '/other/ffmpeg' });
    expect(found).toBe('/custom/ff');
  });
});
