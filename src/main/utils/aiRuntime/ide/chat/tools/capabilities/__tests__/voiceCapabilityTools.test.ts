import { runSpeakTool, runTranscribeTool } from '../voiceCapabilityTools';

describe('runTranscribeTool', () => {
  it('返回 text 与 engine', async () => {
    const result = await runTranscribeTool(
      { path: 'a.wav', language: 'zh' },
      {
        resolvePath: (value) => `C:/ws/${value}`,
        transcribe: async () => ({ text: '你好', engine: 'local' }),
      },
    );
    expect(JSON.parse(result)).toEqual({ text: '你好', engine: 'local' });
  });

  it('转写失败返回 error 前缀', async () => {
    const result = await runTranscribeTool(
      { path: 'a.wav' },
      {
        resolvePath: (value) => value,
        transcribe: async () => {
          throw new Error('bad audio');
        },
      },
    );
    expect(result.startsWith('error: ')).toBe(true);
  });
});

describe('runSpeakTool', () => {
  it('仅合成不播放', async () => {
    const result = await runSpeakTool(
      { text: 'hello' },
      {
        outDir: 'C:/tmp/tts',
        synthesize: async () => ({ ok: true, filePath: 'C:/tmp/tts/a.wav' }),
        play: async () => undefined,
      },
    );
    expect(JSON.parse(result)).toEqual({
      filePath: 'C:/tmp/tts/a.wav',
      played: false,
    });
  });

  it('合成并播放', async () => {
    const played: string[] = [];
    const result = await runSpeakTool(
      { text: 'hello', play: true },
      {
        outDir: 'C:/tmp/tts',
        synthesize: async () => ({ ok: true, filePath: 'C:/tmp/tts/a.wav' }),
        play: async (filePath) => {
          played.push(filePath);
        },
      },
    );
    expect(JSON.parse(result).played).toBe(true);
    expect(played).toEqual(['C:/tmp/tts/a.wav']);
  });

  it('空文本返回 error', async () => {
    const result = await runSpeakTool(
      { text: '   ' },
      {
        outDir: 'C:/tmp/tts',
        synthesize: async () => ({ ok: true, filePath: 'unused' }),
        play: async () => undefined,
      },
    );
    expect(result.startsWith('error: ')).toBe(true);
  });

  it('合成失败返回 error', async () => {
    const result = await runSpeakTool(
      { text: 'hello' },
      {
        outDir: 'C:/tmp/tts',
        synthesize: async () => ({ ok: false, reason: 'engine failed' }),
        play: async () => undefined,
      },
    );
    expect(result).toContain('engine failed');
  });
});
