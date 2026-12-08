/**
 * localSttRuntime 本地转写运行时单测
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalSttRuntime, LocalSttError } from '../localSttRuntime';
import type { LocalSttContract, SttPipeline } from '../localSttContract';

jest.mock('fluent-ffmpeg', () => {
  const nodeFs = jest.requireActual<typeof import('node:fs')>('node:fs');
  const handlers = new Map<string, (arg?: unknown) => void>();
  const command = {
    fail: false,
    outputPath: '',
    audioChannels: jest.fn(),
    audioFrequency: jest.fn(),
    audioCodec: jest.fn(),
    format: jest.fn(),
    output: jest.fn(),
    on: jest.fn(),
    run: jest.fn(),
  };
  command.audioChannels.mockReturnValue(command);
  command.audioFrequency.mockReturnValue(command);
  command.audioCodec.mockReturnValue(command);
  command.format.mockReturnValue(command);
  command.output.mockImplementation((outputPath: string) => {
    command.outputPath = outputPath;
    return command;
  });
  command.on.mockImplementation((event: string, handler: (arg?: unknown) => void) => {
    handlers.set(event, handler);
    return command;
  });
  command.run.mockImplementation(() => {
    if (command.fail) {
      handlers.get('error')?.(new Error('ffmpeg failed'));
      return;
    }
    nodeFs.writeFileSync(command.outputPath, Buffer.from(new Float32Array([0.1, -0.2, 0.3]).buffer));
    handlers.get('end')?.();
  });
  // info 补齐真实模块上的全局路径设置静态方法，避免本地存在 ffmpeg 时误报
  const factory = jest.fn(() => command);
  (factory as unknown as { setFfmpegPath: jest.Mock }).setFfmpegPath = jest.fn(
    () => command,
  );
  return { __esModule: true, default: factory, __command: command };
});

/** ffmpeg 命令替身形状 */
interface FfmpegCommandMock {
  fail: boolean;
  outputPath: string;
  audioChannels: jest.Mock;
  audioFrequency: jest.Mock;
  audioCodec: jest.Mock;
  format: jest.Mock;
  output: jest.Mock;
  on: jest.Mock;
  run: jest.Mock;
}

const ffmpegModule = jest.requireMock('fluent-ffmpeg') as {
  default: jest.Mock;
  __command: FfmpegCommandMock;
};
const ffmpegCommand = ffmpegModule.__command;

let tempDir = '';

/** 构造契约替身 */
function createContract(overrides: Partial<LocalSttContract> = {}): LocalSttContract {
  return {
    isSttModelReady: () => true,
    getCachedSttPipeline: () => null,
    getModelRepo: () => 'test/whisper',
    getModelsDir: () => '/models',
    ...overrides,
  };
}

/** 构造推理管线替身并记录调用 */
function createPipeline(result: unknown = { text: ' 你好 ' }): {
  pipeline: SttPipeline;
  calls: Array<{ audio: Float32Array; options: Record<string, unknown> }>;
} {
  const calls: Array<{ audio: Float32Array; options: Record<string, unknown> }> = [];
  const pipeline: SttPipeline = async (audio, options) => {
    calls.push({ audio, options });
    return result;
  };
  return { pipeline, calls };
}

/** 创建注入了替身的运行时 */
function createRuntime(options: {
  contract?: LocalSttContract | null;
  pipeline?: SttPipeline;
  isModuleAvailable?: () => boolean;
} = {}) {
  const { pipeline } = options.pipeline
    ? { pipeline: options.pipeline }
    : createPipeline();
  return createLocalSttRuntime({
    contract: options.contract === undefined ? createContract() : options.contract,
    isModuleAvailable: options.isModuleAvailable ?? (() => true),
    loadPipeline: async () => pipeline,
    tempDir: () => tempDir,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  ffmpegCommand.fail = false;
  ffmpegCommand.outputPath = '';
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-stt-'));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('localSttRuntime 本地转写', () => {
  it('ffmpeg 参数为 16kHz 单声道 f32le，且清理临时文件', async () => {
    const runtime = createRuntime();
    const text = await runtime.transcribe('/tmp/in.webm', { tier: 'base' });
    expect(text).toBe('你好');
    expect(ffmpegCommand.audioChannels).toHaveBeenCalledWith(1);
    expect(ffmpegCommand.audioFrequency).toHaveBeenCalledWith(16000);
    expect(ffmpegCommand.audioCodec).toHaveBeenCalledWith('pcm_f32le');
    expect(ffmpegCommand.format).toHaveBeenCalledWith('f32le');
    expect(ffmpegCommand.output).toHaveBeenCalledWith(
      expect.stringMatching(/local-stt-.*\.pcm$/),
    );
    expect(fs.existsSync(ffmpegCommand.outputPath)).toBe(false);
  });

  it('契约未就绪返回 LOCAL_STT_NOT_READY', async () => {
    const runtime = createRuntime({
      contract: createContract({ isSttModelReady: () => false }),
    });
    expect(runtime.isAvailable('base')).toBe(false);
    await expect(runtime.transcribe('/tmp/in.webm', { tier: 'base' })).rejects.toMatchObject({
      code: 'LOCAL_STT_NOT_READY',
    });
  });

  it('契约缺失或推理模块不可加载视为未就绪', async () => {
    const missing = createRuntime({ contract: null });
    expect(missing.isAvailable('base')).toBe(false);
    const moduleMissing = createRuntime({ isModuleAvailable: () => false });
    expect(moduleMissing.isAvailable('base')).toBe(false);
  });

  it('解码失败归类为 LOCAL_STT_DECODE_FAILED', async () => {
    ffmpegCommand.fail = true;
    const runtime = createRuntime();
    await expect(runtime.transcribe('/tmp/in.webm', { tier: 'base' })).rejects.toMatchObject({
      code: 'LOCAL_STT_DECODE_FAILED',
    });
  });

  it('推理失败归类为 LOCAL_STT_FAILED 并携带原始信息', async () => {
    const runtime = createRuntime({
      pipeline: async () => {
        throw new Error('onnx boom');
      },
    });
    await expect(runtime.transcribe('/tmp/in.webm', { tier: 'base' })).rejects.toMatchObject({
      code: 'LOCAL_STT_FAILED',
      message: expect.stringContaining('onnx boom'),
    });
  });

  it('空文本返回空串，文本做 trim', async () => {
    const empty = createRuntime({ pipeline: createPipeline({ text: '   ' }).pipeline });
    await expect(empty.transcribe('/tmp/in.webm', { tier: 'base' })).resolves.toBe('');
    const spaced = createRuntime({ pipeline: createPipeline({ text: ' 你好 ' }).pipeline });
    await expect(spaced.transcribe('/tmp/in.webm', { tier: 'base' })).resolves.toBe('你好');
  });

  it('语言映射：显式语言透传，auto 不传 language', async () => {
    const { pipeline, calls } = createPipeline();
    const runtime = createRuntime({ pipeline });
    await runtime.transcribe('/tmp/in.webm', { tier: 'base', language: 'zh' });
    await runtime.transcribe('/tmp/in.webm', { tier: 'base', language: 'auto' });
    expect(calls[0].options).toEqual({
      language: 'zh',
      task: 'transcribe',
      chunk_length_s: 30,
    });
    expect(calls[1].options.language).toBeUndefined();
  });

  it('同一时刻最多 1 个本地推理（互斥队列）', async () => {
    let active = 0;
    let maxActive = 0;
    const releases: Array<() => void> = [];
    const pipeline: SttPipeline = async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((resolve) => {
        releases.push(resolve);
      });
      active -= 1;
      return { text: 'ok' };
    };
    const runtime = createRuntime({ pipeline });
    const first = runtime.transcribe('/tmp/a.webm', { tier: 'base' });
    const second = runtime.transcribe('/tmp/b.webm', { tier: 'base' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(maxActive).toBe(1);
    releases.shift()?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(maxActive).toBe(1);
    releases.shift()?.();
    await Promise.all([first, second]);
    expect(maxActive).toBe(1);
  });

  it('LocalSttError 保留错误码与 cause', () => {
    const cause = new Error('root');
    const error = new LocalSttError('LOCAL_STT_FAILED', 'failed', cause);
    expect(error.code).toBe('LOCAL_STT_FAILED');
    expect(error.cause).toBe(cause);
  });
});
