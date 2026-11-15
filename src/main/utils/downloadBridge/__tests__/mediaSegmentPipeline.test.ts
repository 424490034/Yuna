import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCipheriv } from 'node:crypto';
import type { MediaDownloadPlan } from '../../mediaDownload/types';
import { SegmentDecryptor } from '../../mediaDownload/segmentDecryptor';
import type {
  MediaSegmentEngine,
  SegmentAddParams,
  SegmentEngineSnapshot,
  SegmentPollScheduler,
} from '../mediaSegmentEngine';
import { runSegmentPipeline } from '../mediaSegmentPipeline';

/** 测试密钥 */
const KEY = Buffer.from('00112233445566778899aabbccddeeff', 'hex');

/** 测试初始向量 */
const IV = Buffer.from('0102030405060708090a0b0c0d0e0f10', 'hex');

/**
 * 加密文本
 * @param text 明文
 * @returns 密文
 */
const encrypt = (text: string): Buffer => {
  const cipher = createCipheriv('aes-128-cbc', KEY, IV);
  return Buffer.concat([cipher.update(Buffer.from(text)), cipher.final()]);
};

/** 写文件引擎 */
class FileEngine implements MediaSegmentEngine {
  /** 文件内容表 */
  contents: Map<string, Buffer>;
  /** 任务表 */
  tasks = new Map<string, { dir: string; out: string; size: number }>();
  /** 序号 */
  seq = 0;

  constructor(contents: Map<string, Buffer>) {
    this.contents = contents;
  }

  addUri(params: SegmentAddParams): Promise<string> {
    this.seq += 1;
    const gid = `g${this.seq}`;
    const content = this.contents.get(params.url) ?? Buffer.alloc(0);
    fs.writeFileSync(path.join(params.dir, params.out), content);
    this.tasks.set(gid, {
      dir: params.dir,
      out: params.out,
      size: content.length,
    });
    return Promise.resolve(gid);
  }

  tellStatus(gid: string): Promise<SegmentEngineSnapshot | null> {
    const task = this.tasks.get(gid);
    return Promise.resolve(
      task
        ? {
            status: 'complete',
            completedLength: task.size,
            totalLength: task.size,
          }
        : null,
    );
  }

  pause(): Promise<void> {
    return Promise.resolve();
  }

  resume(): Promise<void> {
    return Promise.resolve();
  }

  remove(gid: string): Promise<void> {
    this.tasks.delete(gid);
    return Promise.resolve();
  }
}

/** 临时目录 */
let tempDir = '';

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-pipeline-'));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('分段流水线', () => {
  it('按顺序解密并组装初始化分片与媒体分片', async () => {
    const contents = new Map<string, Buffer>([
      ['https://cdn.example.com/init', Buffer.from('INIT')],
      ['https://cdn.example.com/a', encrypt('AAA')],
      ['https://cdn.example.com/b', Buffer.from('BBB')],
    ]);
    const engine = new FileEngine(contents);
    const plan: MediaDownloadPlan = {
      kind: 'hls',
      title: 'demo',
      tracks: [
        {
          role: 'video',
          container: 'mp4',
          init: { url: 'https://cdn.example.com/init' },
          segments: [
            {
              url: 'https://cdn.example.com/a',
              sequence: 1,
              key: {
                method: 'AES-128',
                uri: 'https://cdn.example.com/key',
                iv: IV.toString('hex'),
              },
            },
            { url: 'https://cdn.example.com/b', sequence: 2 },
          ],
        },
      ],
    };
    const control: { poll: (() => void | Promise<void>) | null } = {
      poll: null,
    };
    const pollScheduler: SegmentPollScheduler = (callback) => {
      control.poll = callback;
      return () => {
        control.poll = null;
      };
    };
    const runPromise = runSegmentPipeline({
      plan,
      engine,
      tempDir,
      headers: {},
      concurrency: 2,
      retries: 0,
      pollScheduler,
      decryptor: new SegmentDecryptor(async () => KEY),
      onDownloaders: jest.fn(),
      onProgress: jest.fn(),
      isActive: () => true,
    });
    for (let index = 0; index < 4; index += 1) {
      await Promise.resolve();
    }
    for (let index = 0; index < 4; index += 1) {
      await control.poll?.();
      await Promise.resolve();
    }
    const result = await runPromise;
    expect(fs.readFileSync(result.videoPath, 'utf8')).toBe('INITAAABBB');
  });

  it('下载失败时取消全部下载器并抛出错误', async () => {
    const engine = new FileEngine(new Map());
    engine.addUri = async () => {
      throw new Error('上传失败');
    };
    const plan: MediaDownloadPlan = {
      kind: 'hls',
      title: 'demo',
      tracks: [
        {
          role: 'video',
          container: 'mpegts',
          segments: [{ url: 'https://cdn.example.com/a', sequence: 0 }],
        },
      ],
    };
    await expect(
      runSegmentPipeline({
        plan,
        engine,
        tempDir,
        headers: {},
        concurrency: 1,
        retries: 0,
        pollScheduler: () => () => undefined,
        decryptor: new SegmentDecryptor(async () => KEY),
        onDownloaders: jest.fn(),
        onProgress: jest.fn(),
        isActive: () => true,
      }),
    ).rejects.toThrow('上传失败');
  });
});
