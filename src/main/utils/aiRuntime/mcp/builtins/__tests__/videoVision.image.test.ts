/**
 * @jest-environment node
 */
// info 视频理解图片回归测试：确认 storyboard/zoom 返回真实图片 part
// info 历史上包装层读取的是附件引用而非收集到的图片数据，导致图片路径报“Received undefined”
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { resolveFfmpegRuntime } from '../../../../node/ffmpegResolver';

type ContentPart = { type: string; text?: string };

const runtime = resolveFfmpegRuntime();
const ffmpegReady = process.platform === 'win32' && Boolean(runtime.ffmpegPath);

// info 无 ffmpeg 的 CI 直接跳过：该测试验证真实解码与图像合成
const maybeIt = ffmpegReady ? it : it.skip;

describe('video-vision 图片输出', () => {
  maybeIt(
    'video_storyboard 返回 image content 而非错误文本',
    async () => {
      process.env.FFMPEG_PATH = runtime.ffmpegPath ?? '';
      if (runtime.ffprobePath) {
        process.env.FFPROBE_PATH = runtime.ffprobePath;
      }
      const dir = mkdtempSync(join(tmpdir(), 'vv-image-test-'));
      const video = join(dir, 'clip.mp4');
      const made = spawnSync(
        runtime.ffmpegPath ?? 'ffmpeg',
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=12:duration=2',
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video,
        ],
        { encoding: 'utf8' },
      );
      expect(made.status).toBe(0);

      const { createVideoVisionServer } = await import('../videoVision/index');
      const server = createVideoVisionServer();
      const client = new Client({ name: 'video-image-test', version: '0.0.1' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      try {
        const result = await client.callTool({
          name: 'video_storyboard',
          arguments: { input: video },
        });
        const content = (result.content ?? []) as ContentPart[];
        const images = content.filter((part) => part.type === 'image');
        const text = content.filter((part) => part.type === 'text').map((part) => part.text ?? '').join('\n');
        expect(images).toHaveLength(1);
        expect(text).not.toContain('video error');
      } finally {
        await client.close();
        await server.close();
        rmSync(dir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
