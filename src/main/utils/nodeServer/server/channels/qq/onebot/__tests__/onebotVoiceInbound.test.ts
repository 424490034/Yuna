// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/onebotVoiceInbound.test.ts
// info OneBot 语音入站测试：record 段识别、转写拼接、失败降级与临时文件清理

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  extractVoiceSegments,
  resolveVoiceText,
  transcribeVoiceSegments,
  VOICE_DISABLED_HINT,
  VOICE_FAILED_HINT,
  VOICE_TEXT_PREFIX,
} from '../onebotVoiceInbound';
import type { OneBotEventFrame } from '../onebotProtocol';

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
