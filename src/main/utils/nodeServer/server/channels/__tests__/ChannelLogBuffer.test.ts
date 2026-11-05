/**
 * @jest-environment node
 */
// info 渠道日志环形缓冲区测试
// info 覆盖追加、环形上限、按渠道读取与移除

import { ChannelLogBuffer } from '../ChannelLogBuffer';
import type { ChannelLogEntry } from '../types';

/** 构造日志条目 */
function entry(id: string): ChannelLogEntry {
  return {
    id,
    ts: Date.now(),
    level: 'info',
    channelType: 'qq',
    accountId: 'a1',
    message: `msg-${id}`,
  } as ChannelLogEntry;
}

describe('ChannelLogBuffer', () => {
  it('追加后按渠道读取（返回拷贝）', () => {
    const buffer = new ChannelLogBuffer(3);
    buffer.append('ch1', entry('1'));
    const list = buffer.get('ch1');
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('1');
    // info 返回拷贝，外部修改不影响内部
    list.push(entry('9'));
    expect(buffer.get('ch1')).toHaveLength(1);
  });

  it('超过上限时丢弃最旧条目', () => {
    const buffer = new ChannelLogBuffer(2);
    buffer.append('ch1', entry('1'));
    buffer.append('ch1', entry('2'));
    buffer.append('ch1', entry('3'));
    expect(buffer.get('ch1').map((item) => item.id)).toEqual(['2', '3']);
  });

  it('渠道间互不影响，remove 清空对应渠道', () => {
    const buffer = new ChannelLogBuffer(5);
    buffer.append('a', entry('a1'));
    buffer.append('b', entry('b1'));
    buffer.remove('a');
    expect(buffer.get('a')).toHaveLength(0);
    expect(buffer.get('b')).toHaveLength(1);
    // info 移除不存在的渠道不抛错
    expect(() => buffer.remove('ghost')).not.toThrow();
  });
});
