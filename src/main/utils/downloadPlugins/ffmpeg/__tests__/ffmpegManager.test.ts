/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  createFfmpegTestEnvironment,
  createTestSession,
  type FfmpegTestEnvironment,
} from './helpers/ffmpegEnv';
import { takeOperation, waitFor } from './helpers/fakeFfmpeg';

/** 探测输出 */
const PROBE_STDERR = [
  'Input #0, mov,mp4,m4a,3gp,3g2,mj2, from /tmp/in.mp4:',
  '  Duration: 00:00:10.00, start: 0.000000, bitrate: 1000 kb/s',
  '  Stream #0:0: Video: h264 (High), yuv420p, 1920x1080',
  '  Stream #0:1: Audio: aac (LC), 44100 Hz, stereo',
].join('\n');

describe('插件 FFmpeg 能力', () => {
  let env: FfmpegTestEnvironment;

  beforeEach(async () => {
    env = await createFfmpegTestEnvironment();
  });

  afterEach(async () => {
    await env.cleanup();
  });

  it('可用状态与版本来自宿主解析器', async () => {
    const api = createTestSession(env);
    expect(api.available).toBe(true);
    await waitFor(() => api.version === '6.0.1');
    expect(api.version).toBe('6.0.1');
  });

  it('探测媒体信息并忽略探测退出码', async () => {
    const api = createTestSession(env);
    const pending = api.probe({ path: 'input.mp4' });
    const proc = await takeOperation(env.spawner);
    proc.stderr.emit('data', Buffer.from(PROBE_STDERR));
    proc.emit('close', 1);
    const info = await pending;
    expect(info.durationMs).toBe(10_000);
    expect(info.format).toBe('mov');
    expect(info.streams).toEqual([
      { type: 'video', codec: 'h264' },
      { type: 'audio', codec: 'aac' },
    ]);
  });

  it('转码成功后返回输出路径与进度', async () => {
    const api = createTestSession(env);
    const { id } = await api.transcode({
      input: 'input.mp4',
      output: 'ffmpeg-tmp/out.mp4',
    });
    const proc = await takeOperation(env.spawner);
    proc.stderr.emit(
      'data',
      Buffer.from(
        [
          'Duration: 00:00:10.00, start: 0.000000, bitrate: 1 kb/s',
          'frame=42 fps=30 size=1kB time=00:00:05.00 bitrate=1kbits/s speed=2.0x',
        ].join('\n'),
      ),
    );
    proc.emit('close', 0);
    await waitFor(() => api.status(id).state === 'completed');
    const status = api.status(id);
    expect(status.outputPath).toBe('ffmpeg-tmp/out.mp4');
    expect(status.progress).toEqual({
      percent: 50,
      timeMs: 5000,
      speed: '2.0x',
    });
  });

  it('非零退出、启动失败都会进入失败状态', async () => {
    const api = createTestSession(env);
    const first = await api.transcode({
      input: 'input.mp4',
      output: 'ffmpeg-tmp/first.mp4',
    });
    const firstProc = await takeOperation(env.spawner);
    firstProc.emit('close', 1);
    await waitFor(() => api.status(first.id).state === 'failed');
    expect(api.status(first.id).error?.code).toBe(
      'plugin.ffmpeg.exit_nonzero',
    );

    const second = await api.transcode({
      input: 'input.mp4',
      output: 'ffmpeg-tmp/second.mp4',
    });
    const secondProc = await takeOperation(env.spawner);
    secondProc.emit('error', new Error('ENOENT'));
    await waitFor(() => api.status(second.id).state === 'failed');
    expect(api.status(second.id).error?.code).toBe(
      'plugin.ffmpeg.spawn_error',
    );
  });

  it('拒绝已存在输出、缺失输入与越界路径', async () => {
    await env.storage.write('ffmpeg-tmp/existing.mp4', 'x');
    const api = createTestSession(env);
    await expect(
      api.transcode({
        input: 'input.mp4',
        output: 'ffmpeg-tmp/existing.mp4',
      }),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.output_exists' });
    await expect(
      api.transcode({
        input: 'missing.mp4',
        output: 'ffmpeg-tmp/missing.mp4',
      }),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.input_not_found' });
    await expect(
      api.transcode({
        input: '../secret.mp4',
        output: 'ffmpeg-tmp/escape.mp4',
      }),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.input_outside_scope' });
    await expect(
      api.transcode({
        input: 'playlist.m3u8',
        output: 'ffmpeg-tmp/playlist.mp4',
      }),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.input_unsupported' });
    await expect(
      api.transcode({
        input: 'input.mp4',
        output: 'outside.mp4',
      }),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.output_invalid' });
  });

  it('钩子内只允许读取当前任务文件', async () => {
    const taskDir = path.join(env.baseDir, 'task');
    await fsp.mkdir(taskDir, { recursive: true });
    const allowed = path.join(taskDir, 'done.mp4');
    const outside = path.join(env.baseDir, 'other.mp4');
    await fsp.writeFile(allowed, 'allowed');
    await fsp.writeFile(outside, 'outside');
    const api = createTestSession(env, {
      mode: 'hook',
      taskId: 'task-1',
      allowedInputPaths: [taskDir, allowed],
    });
    await expect(
      api.transcode({
        input: outside,
        output: 'ffmpeg-tmp/outside.mp4',
      }),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.input_outside_scope' });
    const started = await api.transcode({
      input: allowed,
      output: 'ffmpeg-tmp/allowed.mp4',
    });
    const proc = await takeOperation(env.spawner);
    proc.emit('close', 0);
    await waitFor(() => api.status(started.id).state === 'completed');
  });

  it('危险编码不会启动子进程', async () => {
    const api = createTestSession(env);
    await expect(
      api.transcode({
        input: 'input.mp4',
        output: 'ffmpeg-tmp/bad.mp4',
        videoCodec: '-y',
      }),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.invalid_argument' });
    expect(env.spawner.operations).toHaveLength(0);
  });
});
