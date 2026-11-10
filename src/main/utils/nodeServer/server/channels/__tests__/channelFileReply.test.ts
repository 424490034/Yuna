/**
 * 渠道文件回发链路测试
 * 覆盖：OutboundContent file 守卫、文件校验、回发工具、各适配器 file 分支、提示词注入
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  validateReplyFile,
  sendFileViaAdapter,
} from '../ChannelFileReplyCore';
import { buildChannelFileReplyTools } from '../channelFileReplyTools';
import { isFileOutboundContent, type OutboundMessage, type ChannelAdapter } from '../types';
import { TELEGRAM_CAPABILITY, QQ_CAPABILITY } from '../types';

// info logger 隔离
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info 构造临时文件
function makeTempFile(content: string): string {
  const p = path.join(os.tmpdir(), `ch-file-reply-${Date.now()}-${Math.floor(Math.random() * 1e6)}.txt`);
  fs.writeFileSync(p, content);
  return p;
}

// info 构造最小适配器替身
function makeAdapter(channelType: string, supportsFile: boolean, sendImpl?: (m: never) => unknown): ChannelAdapter {
  const adapter = {
    channelType,
    capabilities: { ...(channelType === 'telegram' ? TELEGRAM_CAPABILITY : QQ_CAPABILITY), supportsFile },
    send: sendImpl ?? jest.fn(async () => ({ externalMessageId: 'm1', internalMessageId: 'm1', sentAt: Date.now() })),
  } as unknown as ChannelAdapter;
  return adapter;
}

describe('isFileOutboundContent 守卫', () => {
  it('file 内容命中守卫', () => {
    expect(isFileOutboundContent({ type: 'file', absPath: 'D:/a.pdf' })).toBe(true);
  });
  it('空路径不命中', () => {
    expect(isFileOutboundContent({ type: 'file', absPath: '' })).toBe(false);
  });
  it('text/markdown/card 不命中', () => {
    expect(isFileOutboundContent({ type: 'text', text: 'x' })).toBe(false);
    expect(isFileOutboundContent({ type: 'markdown', text: 'x' })).toBe(false);
    expect(isFileOutboundContent({ type: 'card', payload: {} })).toBe(false);
  });
});

describe('validateReplyFile 校验', () => {
  it('绝对路径存在的文件合法', () => {
    const f = makeTempFile('hello');
    try {
      expect(validateReplyFile(f)).toBeNull();
    } finally {
      fs.rmSync(f, { force: true });
    }
  });
  it('相对路径拒绝', () => {
    expect(validateReplyFile('relative/a.txt')).toContain('绝对路径');
  });
  it('不存在文件拒绝', () => {
    expect(validateReplyFile('D:/ghost/none.txt')).toContain('不存在');
  });
  it('目录拒绝', () => {
    expect(validateReplyFile(os.tmpdir())).toContain('不是文件');
  });
  it('空文件拒绝', () => {
    const f = makeTempFile('');
    try {
      expect(validateReplyFile(f)).toContain('为空');
    } finally {
      fs.rmSync(f, { force: true });
    }
  });
});

describe('sendFileViaAdapter 回发', () => {
  it('能力不支持时拒绝', async () => {
    const f = makeTempFile('x');
    try {
      const result = await sendFileViaAdapter(makeAdapter('wechat', false), 'chat1', f);
      expect(result.ok).toBe(false);
      expect(result.error).toContain('不支持发送文件');
    } finally {
      fs.rmSync(f, { force: true });
    }
  });
  it('支持渠道发送成功并携带 file 消息', async () => {
    const f = makeTempFile('payload');
    const sendFn = jest.fn(async () => ({ externalMessageId: 'doc1', internalMessageId: 'doc1', sentAt: Date.now() }));
    try {
      const result = await sendFileViaAdapter(makeAdapter('telegram', true, sendFn as never), 'chat1', f, { filename: 'out.pdf' });
      expect(result.ok).toBe(true);
      expect(result.externalMessageId).toBe('doc1');
      expect(sendFn).toHaveBeenCalledTimes(1);
      const sent = (sendFn.mock.calls[0] as unknown[])[0] as { content: OutboundMessage['content']; suppressVoice?: boolean };
      expect(sent.content.type).toBe('file');
      if (sent.content.type === 'file') {
        expect(sent.content.absPath).toBe(f);
        expect(sent.content.filename).toBe('out.pdf');
      }
      expect(sent.suppressVoice).toBe(true);
    } finally {
      fs.rmSync(f, { force: true });
    }
  });
});

describe('buildChannelFileReplyTools 工具', () => {
  it('工具集包含 send_file_to_channel 且成功执行', async () => {
    const f = makeTempFile('data');
    const sendFn = jest.fn(async () => ({ externalMessageId: 'm9', internalMessageId: 'm9', sentAt: Date.now() }));
    try {
      const tools = buildChannelFileReplyTools({
        adapter: makeAdapter('telegram', true, sendFn as never),
        externalChatId: 'chat9',
      });
      expect(tools.send_file_to_channel).toBeDefined();
      const exec = (tools.send_file_to_channel as unknown as { execute: (i: unknown) => Promise<string> }).execute;
      const out = JSON.parse(await exec({ abs_path: f }));
      expect(out.ok).toBe(true);
      expect(out.externalMessageId).toBe('m9');
    } finally {
      fs.rmSync(f, { force: true });
    }
  });
  it('失败时返回 ok:false 与错误信息', async () => {
    const tools = buildChannelFileReplyTools({
      adapter: makeAdapter('telegram', true),
      externalChatId: 'chat9',
    });
    const exec = (tools.send_file_to_channel as unknown as { execute: (i: unknown) => Promise<string> }).execute;
    const out = JSON.parse(await exec({ abs_path: 'D:/ghost.txt' }));
    expect(out.ok).toBe(false);
    expect(out.error).toContain('不存在');
  });
});

describe('提示词注入（file 附件场景）', () => {
  it('buildChannelTurnSystemPrompt 带 hasFileAttachment 时注入转换回发指引', async () => {
    const { buildChannelTurnSystemPrompt } = await import('../channelTurnPromptCore');
    const profile = {
      skills: [],
      systemPrompt: '',
      defaultWorkspaceRoot: '',
      workspaceRoots: [],
    } as never;
    const withFile = buildChannelTurnSystemPrompt(profile, '', { hasFileAttachment: true });
    expect(withFile).toContain('send_file_to_channel');
    expect(withFile).toContain('filee');
    const withoutFile = buildChannelTurnSystemPrompt(profile, '');
    expect(withoutFile).not.toContain('send_file_to_channel');
  });

  it('readChannelAttachmentRefs 过滤 file_ref', async () => {
    const { readChannelAttachmentRefs } = await import('../ChannelAttachmentTurnBridge');
    const refs = readChannelAttachmentRefs({
      channelAttachments: [
        { kind: 'file_ref', relPath: '.yuna/ide-attachments/a.pdf' },
        { kind: 'image_ref', relPath: '.yuna/ide-attachments/b.png', sha256: 'x' },
        { bad: true },
      ],
    });
    expect(refs).toHaveLength(2);
    expect(refs.some((r) => r.kind === 'file_ref')).toBe(true);
  });
});
