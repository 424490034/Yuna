/**
 * 会话片段的定位锚点与命令解析单测
 *
 * @jest-environment node
 */

import {
  createClipPayload,
  formatClipLocator,
  parseClipLocator,
} from '../docs/sessionClipCore';
import { parseSessionClipCommand } from '../docs/sessionClipCommandCore';

describe('片段定位锚点', () => {
  it('载荷保留来源会话与消息编号', () => {
    const payload = createClipPayload([{ role: 'user', content: '内容' }], {
      now: 1000,
      anchor: {
        threadId: 'thread-1',
        sessionFile: 'D:/sessions/thread-1.jsonl',
        messageIds: ['m1', 'm2'],
        startIndex: 3,
        endIndex: 4,
      },
    });

    expect(payload.anchor?.threadId).toBe('thread-1');
    expect(payload.anchor?.messageIds).toEqual(['m1', 'm2']);
    expect(payload.anchor?.startIndex).toBe(3);
  });

  it('定位地址可在片段编号与地址之间往返', () => {
    const payload = createClipPayload([{ role: 'user', content: '内容' }], { now: 2000 });
    const locator = formatClipLocator(payload.id);

    expect(locator).toBe(`session-clip://${payload.id}`);
    expect(parseClipLocator(locator)).toBe(payload.id);
    expect(parseClipLocator(payload.id)).toBe(payload.id);
    expect(parseClipLocator('https://example.com/clip')).toBeNull();
  });
});

describe('parseSessionClipCommand', () => {
  it('普通 /share 为创建片段', () => {
    expect(parseSessionClipCommand('/share')).toEqual({ kind: 'create' });
    expect(parseSessionClipCommand('/share 我的标题')).toEqual({ kind: 'create' });
  });

  it('seal 子命令携带可选口令', () => {
    expect(parseSessionClipCommand('/share seal')).toEqual({ kind: 'seal' });
    expect(parseSessionClipCommand('/share seal 口令123')).toEqual({
      kind: 'seal',
      passphrase: '口令123',
    });
  });

  it('定位地址解析为读取片段', () => {
    expect(parseSessionClipCommand('/share session-clip://clip-abc-1')).toEqual({
      kind: 'read',
      id: 'clip-abc-1',
    });
    expect(parseSessionClipCommand('/share clip-abc-1')).toEqual({
      kind: 'read',
      id: 'clip-abc-1',
    });
  });
});
