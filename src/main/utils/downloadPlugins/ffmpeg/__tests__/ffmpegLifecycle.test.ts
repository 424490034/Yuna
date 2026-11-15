/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { resolvePluginTempRoot } from '../ffmpegCleanup';
import {
  createFfmpegTestEnvironment,
  createTestSession,
  type FfmpegTestEnvironment,
} from './helpers/ffmpegEnv';
import { takeOperation, waitFor } from './helpers/fakeFfmpeg';

/** 创建指定插件会话 */
const createSessionFor = (env: FfmpegTestEnvironment, pluginId: string) =>
  env.manager.createSession({
    pluginId,
    storage: env.storage,
    storageRoot: env.storageRoot,
    scope: { mode: 'command' },
  });

describe('插件 FFmpeg 生命周期', () => {
  let env: FfmpegTestEnvironment;

  beforeEach(async () => {
    env = await createFfmpegTestEnvironment();
  });

  afterEach(async () => {
    await env.cleanup();
  });

  it('每插件与全局并发均受限', async () => {
    const first = createTestSession(env);
    await first.transcode({
      input: 'input.mp4',
      output: 'ffmpeg-tmp/a.mp4',
    });
    await expect(
      first.transcode({
        input: 'input.mp4',
        output: 'ffmpeg-tmp/b.mp4',
      }),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.too_many_operations' });

    const second = createSessionFor(env, 'plugin.second');
    await second.transcode({
      input: 'input.mp4',
      output: 'ffmpeg-tmp/c.mp4',
    });
    const third = createSessionFor(env, 'plugin.third');
    await expect(
      third.transcode({
        input: 'input.mp4',
        output: 'ffmpeg-tmp/d.mp4',
      }),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.too_many_operations' });
  });

  it('终止操作先发送 SIGTERM 并进入终止状态', async () => {
    const api = createTestSession(env);
    const { id } = await api.transcode({
      input: 'input.mp4',
      output: 'ffmpeg-tmp/abort.mp4',
    });
    const proc = await takeOperation(env.spawner);
    expect(api.abort(id)).toBe(true);
    expect(proc.kill).toHaveBeenCalledWith('SIGTERM');
    proc.emit('close', null);
    await waitFor(() => api.status(id).state === 'aborted');
    expect(api.status(id).error?.code).toBe('plugin.ffmpeg.aborted');
  });

  it('超时终止并返回超时错误', async () => {
    const api = createTestSession(env);
    const { id } = await api.transcode({
      input: 'input.mp4',
      output: 'ffmpeg-tmp/timeout.mp4',
      timeoutMs: 20,
    });
    const proc = await takeOperation(env.spawner);
    await waitFor(() => proc.kill.mock.calls.length > 0);
    proc.emit('close', null);
    await waitFor(() => api.status(id).state === 'aborted');
    expect(api.status(id).error?.code).toBe('plugin.ffmpeg.timeout');
  });

  it('输出计入配额，超限时删除产物', async () => {
    const quotaEnv = await createFfmpegTestEnvironment(100);
    try {
      const api = createTestSession(quotaEnv);
      const { id } = await api.transcode({
        input: 'input.mp4',
        output: 'ffmpeg-tmp/quota.mp4',
      });
      const proc = await takeOperation(quotaEnv.spawner);
      const absolute = path.join(
        quotaEnv.storageRoot,
        'ffmpeg-tmp',
        'quota.mp4',
      );
      await fsp.writeFile(absolute, Buffer.alloc(200));
      proc.emit('close', 0);
      await waitFor(() => api.status(id).state === 'failed');
      expect(api.status(id).error?.code).toBe(
        'plugin.ffmpeg.quota_exceeded',
      );
      await expect(
        quotaEnv.storage.exists('ffmpeg-tmp/quota.mp4'),
      ).resolves.toBe(false);
    } finally {
      await quotaEnv.cleanup();
    }
  });

  it('任务结束终止操作并清理临时目录', async () => {
    const api = createTestSession(env, {
      mode: 'command',
      taskId: 'task-lifecycle',
    });
    await api.transcode({
      input: 'input.mp4',
      output: 'ffmpeg-tmp/task.mp4',
    });
    const proc = await takeOperation(env.spawner);
    const finishing = env.manager.finishTask('task-lifecycle');
    proc.emit('close', null);
    await finishing;
    await expect(
      fsp.stat(resolvePluginTempRoot(env.baseDir, 'demo.ffmpeg')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
