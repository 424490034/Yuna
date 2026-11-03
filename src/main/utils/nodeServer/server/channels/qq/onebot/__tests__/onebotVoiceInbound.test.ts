// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/onebotVoiceInbound.test.ts
// info OneBot 语音入站测试：record 段识别、转写拼接、失败降级与临时文件清理

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import axios from 'axios';

import {
  downloadAudioToTemp,
  extractVoiceSegments,
  isAllowedAudioUrl,
  resolveVoiceText,
  transcribeVoiceSegments,
  VOICE_DISABLED_HINT,
  VOICE_FAILED_HINT,
  VOICE_TEXT_PREFIX,
} from '../onebotVoiceInbound';
import type { OneBotEventFrame } from '../onebotProtocol';

jest.mock('axios');

// info 构造最小事件帧
function makeFrame(message: OneBotEventFrame['message']): OneBotEventFrame {
  return {
    post_type: 'message',
    message_type: 'private',
    message_id: 1,
    user_id: 100,
    message,
    time: 1,
  };
}

// info 创建真实临时文件，用于验证清理行为
function makeTempAudio(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onebot-voice-'));
  const filePath = path.join(dir, 'voice.wav');
  fs.writeFileSync(filePath, 'audio');
  return filePath;
}

describe('extractVoiceSegments', () => {
  it('识别 record 段的 url 与 file', () => {
    const frame = makeFrame([
      { type: 'text', data: { text: '听一下' } },
      { type: 'record', data: { url: 'https://x/a.amr', file: 'a.amr' } },
      { type: 'image', data: { url: 'https://x/a.png' } },
    ]);
    expect(extractVoiceSegments(frame)).toEqual([{ url: 'https://x/a.amr', file: 'a.amr' }]);
  });

  it('record 段缺少 data 时仍视为语音内容', () => {
    const frame = makeFrame([{ type: 'record', data: {} }]);
    expect(extractVoiceSegments(frame)).toEqual([{}]);
  });

  it('字符串消息与无 record 的段返回空数组', () => {
    expect(extractVoiceSegments(makeFrame('hello'))).toEqual([]);
    expect(extractVoiceSegments(makeFrame([{ type: 'text', data: { text: 'hi' } }]))).toEqual([]);
  });
});

describe('transcribeVoiceSegments', () => {
  it('逐条转写并统一添加语音前缀', async () => {
    const text = await transcribeVoiceSegments(
      [{ url: 'https://x/1.amr' }, { file: '2.amr' }],
      {
        resolveAudio: async (segment) => (segment.url ? '/tmp/1.amr' : '/tmp/2.amr'),
        transcribe: async (audioPath) => (audioPath === '/tmp/1.amr' ? ' 你好 ' : '世界'),
        removeAudio: async () => undefined,
      },
    );
    expect(text).toBe(`${VOICE_TEXT_PREFIX}你好\n${VOICE_TEXT_PREFIX}世界`);
  });

  it('单条转写失败输出降级提示且不中断后续条目', async () => {
    const text = await transcribeVoiceSegments(
      [{ url: 'https://x/1.amr' }, { url: 'https://x/2.amr' }],
      {
        resolveAudio: async (segment) => (segment.url === 'https://x/1.amr' ? '/tmp/bad.amr' : '/tmp/ok.amr'),
        transcribe: async (audioPath) => {
          if (audioPath === '/tmp/bad.amr') {
            throw new Error('decode failed');
          }
          return '第二条';
        },
        removeAudio: async () => undefined,
      },
    );
    expect(text).toBe(`${VOICE_FAILED_HINT}\n${VOICE_TEXT_PREFIX}第二条`);
  });

  it('转写结果为空时按失败降级', async () => {
    const text = await transcribeVoiceSegments([{ url: 'https://x/1.amr' }], {
      resolveAudio: async () => '/tmp/empty.amr',
      transcribe: async () => '   ',
      removeAudio: async () => undefined,
    });
    expect(text).toBe(VOICE_FAILED_HINT);
  });

  it('转写结束后删除临时音频文件', async () => {
    const audioPath = makeTempAudio();
    await transcribeVoiceSegments([{ url: 'https://x/1.amr' }], {
      resolveAudio: async () => audioPath,
      transcribe: async () => '你好',
    });
    expect(fs.existsSync(audioPath)).toBe(false);
  });

  it('转写抛错时同样清理临时音频文件', async () => {
    const audioPath = makeTempAudio();
    await transcribeVoiceSegments([{ url: 'https://x/1.amr' }], {
      resolveAudio: async () => audioPath,
      transcribe: async () => {
        throw new Error('boom');
      },
    });
    expect(fs.existsSync(audioPath)).toBe(false);
  });
});

describe('resolveVoiceText', () => {
  it('无语音段返回 undefined', async () => {
    await expect(
      resolveVoiceText([], true, {
        resolveAudio: async () => '/tmp/a.wav',
        transcribe: async () => '你好',
      }),
    ).resolves.toBeUndefined();
  });

  it('开关关闭时返回提示文本', async () => {
    await expect(
      resolveVoiceText([{ url: 'https://x/1.amr' }], false, {
        resolveAudio: async () => '/tmp/a.wav',
        transcribe: async () => '你好',
      }),
    ).resolves.toBe(VOICE_DISABLED_HINT);
  });

  it('开关开启时返回转写文本', async () => {
    await expect(
      resolveVoiceText([{ url: 'https://x/1.amr' }], true, {
        resolveAudio: async () => '/tmp/a.wav',
        transcribe: async () => '你好',
        removeAudio: async () => undefined,
      }),
    ).resolves.toBe(`${VOICE_TEXT_PREFIX}你好`);
  });
});

describe('downloadAudioToTemp SSRF 防护', () => {
  const axiosGet = axios.get as unknown as jest.Mock;

  beforeEach(() => {
    axiosGet.mockReset();
  });

  it('允许公网 http/https 地址', () => {
    expect(isAllowedAudioUrl('https://example.com/a.amr')).toBe(true);
    expect(isAllowedAudioUrl('http://8.8.8.8/a.amr')).toBe(true);
  });

  it('拒绝非 http(s)、环回、私有与链路本地地址', () => {
    expect(isAllowedAudioUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedAudioUrl('ftp://example.com/a.amr')).toBe(false);
    expect(isAllowedAudioUrl('http://127.0.0.1/a.amr')).toBe(false);
    expect(isAllowedAudioUrl('http://10.0.0.5/a.amr')).toBe(false);
    expect(isAllowedAudioUrl('http://172.16.1.1/a.amr')).toBe(false);
    expect(isAllowedAudioUrl('http://192.168.1.1/a.amr')).toBe(false);
    expect(isAllowedAudioUrl('http://169.254.1.1/a.amr')).toBe(false);
    expect(isAllowedAudioUrl('http://[::1]/a.amr')).toBe(false);
    expect(isAllowedAudioUrl('http://[fc00::1]/a.amr')).toBe(false);
    expect(isAllowedAudioUrl('http://localhost/a.amr')).toBe(false);
  });

  it('私有地址在发起请求前即拒绝', async () => {
    await expect(
      downloadAudioToTemp('http://192.168.1.10/a.amr', os.tmpdir()),
    ).rejects.toThrow('不安全');
    expect(axiosGet).not.toHaveBeenCalled();
  });

  it('下载时限制体积、超时且不跟随重定向', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onebot-voice-dl-'));
    axiosGet.mockResolvedValue({ data: new ArrayBuffer(4) });

    const filePath = await downloadAudioToTemp('https://example.com/a.amr', dir);

    expect(fs.existsSync(filePath)).toBe(true);
    expect(axiosGet).toHaveBeenCalledWith(
      'https://example.com/a.amr',
      expect.objectContaining({
        timeout: 20_000,
        maxContentLength: 20 * 1024 * 1024,
        maxRedirects: 0,
      }),
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
