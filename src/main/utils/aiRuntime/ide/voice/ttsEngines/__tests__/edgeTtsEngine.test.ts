/**
 * Edge 在线语音引擎单测（SSML、帧解析、播放清理、中断）
 * @jest-environment node
 */

// info 隔离真实网络：合成会话测试只校验超时分支
jest.mock('ws', () => {
  /** 不建立连接的假 WebSocket */
  class FakeWebSocket {
    on = jest.fn();
    send = jest.fn();
    close = jest.fn();
    removeAllListeners = jest.fn();
  }
  return { __esModule: true, default: FakeWebSocket };
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildEdgeSsml,
  createEdgeTtsEngine,
  escapeXml,
  generateSecMsGec,
  parseEdgeAudioFrame,
  resolveEdgeLanguage,
  synthesizeEdgeAudio,
} from '../edgeTtsEngine';

/** 构造二进制帧：2 字节头长度 + 头 + 音频体 */
function makeBinaryFrame(header: string, body: Buffer): Buffer {
  const headerBuffer = Buffer.from(header, 'utf8');
  const prefix = Buffer.alloc(2);
  prefix.writeUInt16BE(headerBuffer.length, 0);
  return Buffer.concat([prefix, headerBuffer, body]);
}

describe('Edge SSML 构建', () => {
  it('转义 XML 特殊字符', () => {
    expect(escapeXml(`<ping a="1">&'`)).toBe('&lt;ping a=&quot;1&quot;&gt;&amp;&apos;');
  });

  it('SSML 使用音色语言并转义正文', () => {
    const ssml = buildEdgeSsml('你好 <世界>', 'zh-CN-XiaoxiaoNeural');
    expect(ssml).toContain("xml:lang='zh-CN'");
    expect(ssml).toContain("name='zh-CN-XiaoxiaoNeural'");
    expect(ssml).toContain('你好 &lt;世界&gt;');
    expect(ssml).not.toContain('<世界>');
  });

  it('按音色前缀推断语言，非法前缀回落中文', () => {
    expect(resolveEdgeLanguage('en-US-AriaNeural')).toBe('en-US');
    expect(resolveEdgeLanguage('custom-voice')).toBe('zh-CN');
  });

  it('GEC 令牌为 64 位大写摘要且按 5 分钟窗口稳定', () => {
    const first = generateSecMsGec(1_700_000_000_000);
    expect(first).toMatch(/^[0-9A-F]{64}$/);
    expect(generateSecMsGec(1_700_000_050_000)).toBe(first);
    expect(generateSecMsGec(1_700_000_300_000)).not.toBe(first);
  });
});

describe('Edge 二进制帧解析', () => {
  it('偏移 2 字节头后拼接音频体', () => {
    const audio = Buffer.from([0x01, 0x02, 0x03, 0x04]);
    const frame = makeBinaryFrame('Path:audio\r\nContent-Type:audio/mpeg', audio);
    const parsed = parseEdgeAudioFrame(frame);
    expect(parsed).not.toBeNull();
    expect(Buffer.compare(parsed as Buffer, audio)).toBe(0);
  });

  it('非音频帧返回 null', () => {
    const frame = makeBinaryFrame('Path:turn.end\r\n', Buffer.alloc(0));
    expect(parseEdgeAudioFrame(frame)).toBeNull();
    expect(parseEdgeAudioFrame(Buffer.from([0x00]))).toBeNull();
  });
});

describe('Edge 合成会话', () => {
  it('超时抛可识别错误', async () => {
    await expect(
      synthesizeEdgeAudio('你好', 'zh-CN-XiaoxiaoNeural', { timeoutMs: 5 }),
    ).rejects.toMatchObject({ code: 'EDGE_TTS_TIMEOUT' });
  });
});

describe('Edge 引擎播放', () => {
  it('合成 mp3 -> 转 wav -> 播放 -> 清理临时文件', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-tts-'));
    const synthesize = jest.fn().mockResolvedValue(Buffer.from('mp3'));
    const convert = jest.fn().mockResolvedValue(undefined);
    const play = jest.fn().mockResolvedValue(undefined);
    const engine = createEdgeTtsEngine({
      synthesize,
      convert,
      play,
      tempDir: () => tempDir,
    });

    await engine.speak({
      text: '  你好  ',
      profile: {
        engine: 'edge',
        edgeVoice: 'zh-CN-XiaoxiaoNeural',
        localTtsModel: 'mms-en',
        localTtsVoice: '',
        systemVoice: '',
        rate: null,
        volume: 100,
      },
    });

    expect(synthesize).toHaveBeenCalledWith('你好', 'zh-CN-XiaoxiaoNeural', null);
    const [mp3Path, wavPath] = convert.mock.calls[0] as [string, string];
    expect(mp3Path.endsWith('.mp3')).toBe(true);
    expect(wavPath.endsWith('.wav')).toBe(true);
    expect(play).toHaveBeenCalledWith(wavPath);
    expect(fs.existsSync(mp3Path)).toBe(false);
    expect(fs.existsSync(wavPath)).toBe(false);
  });

  it('播放音量透传转码', async () => {
    const convert = jest.fn().mockResolvedValue(undefined);
    const engine = createEdgeTtsEngine({
      synthesize: jest.fn().mockResolvedValue(Buffer.from('mp3')),
      convert,
      play: jest.fn().mockResolvedValue(undefined),
      tempDir: () => os.tmpdir(),
    });

    await engine.speak({
      text: '你好',
      profile: {
        engine: 'edge',
        edgeVoice: 'zh-CN-XiaoxiaoNeural',
        localTtsModel: 'mms-en',
        localTtsVoice: '',
        systemVoice: '',
        rate: 2,
        volume: 60,
      },
    });

    expect(convert).toHaveBeenCalledWith(
      expect.stringMatching(/\.mp3$/),
      expect.stringMatching(/\.wav$/),
      60,
    );
  });

  it('stop 关闭播放并让在途合成以 TTS_ABORTED 结束', async () => {
    const stopPlayback = jest.fn();
    let resolveAudio: ((buffer: Buffer) => void) | undefined;
    const synthesize = jest.fn(
      () => new Promise<Buffer>((resolve) => {
        resolveAudio = resolve;
      }),
    );
    const engine = createEdgeTtsEngine({
      synthesize,
      convert: jest.fn().mockResolvedValue(undefined),
      play: jest.fn().mockResolvedValue(undefined),
      stopPlayback,
      tempDir: () => os.tmpdir(),
    });

    const pending = engine.speak({
      text: '正在合成',
      profile: {
        engine: 'edge',
        edgeVoice: 'zh-CN-XiaoxiaoNeural',
        localTtsModel: 'mms-en',
        localTtsVoice: '',
        systemVoice: '',
        rate: null,
        volume: 100,
      },
    });
    await Promise.resolve();
    engine.stop();
    resolveAudio?.(Buffer.from('late'));
    await expect(pending).rejects.toMatchObject({ code: 'TTS_ABORTED' });
    expect(stopPlayback).toHaveBeenCalledTimes(1);
  });
});
