/**
 * outputChannelRegistry 测试 — 通道注册 / 命名 / 内容缓冲上限。
 */

import {
  OUTPUT_CHANNEL_BUFFER_LIMIT,
  extensionChannelId,
  formatChannelTimestamp,
  resetOutputChannelRegistryForTest,
  getOutputChannelBufferRegistry,
} from '../../../../../../agent-chat/src/utils/outputChannelRegistry';

describe('outputChannelRegistry', () => {
  beforeEach(() => {
    resetOutputChannelRegistryForTest();
  });

  it('扩展通道命名遵循官方 id 池规则', () => {
    expect(extensionChannelId('pub.ext', 'My Channel')).toBe(
      'extension-output-pub.ext-#1-My Channel',
    );
    expect(extensionChannelId('pub.ext', 'Second')).toBe(
      'extension-output-pub.ext-#2-Second',
    );
    // info 同名通道不复用计数器（官方按自增序命名）
    expect(extensionChannelId('pub.ext', 'My Channel')).toBe(
      'extension-output-pub.ext-#3-My Channel',
    );
  });

  it('注册通道并列出（按注册序）', () => {
    const registry = getOutputChannelBufferRegistry();
    registry.registerChannel({ id: 'git', label: 'Git', log: false });
    registry.registerChannel({ id: 'tsserver', label: 'TypeScript', log: true });
    const channels = registry.getChannels();
    expect(channels.map((c) => c.id)).toEqual(['git', 'tsserver']);
    expect(registry.getChannel('git')?.label).toBe('Git');
    expect(registry.getChannel('missing')).toBeUndefined();
  });

  it('重复注册同 id 通道为幂等（首个胜出）', () => {
    const registry = getOutputChannelBufferRegistry();
    registry.registerChannel({ id: 'git', label: 'Git', log: false });
    registry.registerChannel({ id: 'git', label: 'Git Again', log: false });
    expect(registry.getChannels()).toHaveLength(1);
    expect(registry.getChannel('git')?.label).toBe('Git');
  });

  it('移除通道并通知监听', () => {
    const registry = getOutputChannelBufferRegistry();
    const removed: string[] = [];
    registry.onDidRemoveChannel((id) => removed.push(id));
    registry.registerChannel({ id: 'a', label: 'A', log: false });
    registry.registerChannel({ id: 'b', label: 'B', log: false });
    registry.removeChannel('a');
    expect(registry.getChannels().map((c) => c.id)).toEqual(['b']);
    expect(removed).toEqual(['a']);
  });

  it('append 超出缓冲上限时从头丢弃最旧行', () => {
    const registry = getOutputChannelBufferRegistry();
    registry.registerChannel({ id: 'demo', label: 'Demo', log: false });
    const channel = registry.getChannelBuffer('demo');
    if (!channel) {
      throw new Error('channel buffer missing');
    }
    // info 构造超限内容：每行恰 10 字符（L + 8 位序号 + 换行）
    const lineCount = Math.ceil((OUTPUT_CHANNEL_BUFFER_LIMIT + 1) / 10);
    const makeLine = (i: number): string => `L${String(i).padStart(8, '0')}\n`;
    for (let i = 0; i < lineCount; i += 1) {
      channel.append(makeLine(i));
    }
    const text = channel.getValue();
    expect(text.length).toBeLessThanOrEqual(OUTPUT_CHANNEL_BUFFER_LIMIT);
    // info 超限后从头截断：缓冲不再以首行开头（旧内容部分丢失）
    expect(text.startsWith(makeLine(0))).toBe(false);
    expect(text.endsWith(makeLine(lineCount - 1))).toBe(true);
  });

  it('appendLine 追加并换行；clear 清空内容', () => {
    const registry = getOutputChannelBufferRegistry();
    registry.registerChannel({ id: 'c1', label: 'C1', log: false });
    const channel = registry.getChannelBuffer('c1');
    if (!channel) {
      throw new Error('channel buffer missing');
    }
    channel.appendLine('hello');
    channel.append('world\n');
    expect(channel.getValue()).toBe('hello\nworld\n');
    channel.clear();
    expect(channel.getValue()).toBe('');
  });

  it('getChannelBuffer 对未注册通道返回 undefined', () => {
    const registry = getOutputChannelBufferRegistry();
    expect(registry.getChannelBuffer('ghost')).toBeUndefined();
  });

  it('onDidRegisterChannel 通知新通道', () => {
    const registry = getOutputChannelBufferRegistry();
    const registered: string[] = [];
    registry.onDidRegisterChannel((id) => registered.push(id));
    registry.registerChannel({ id: 'new', label: 'New', log: false });
    expect(registered).toEqual(['new']);
  });

  it('formatChannelTimestamp 输出 HH:mm:ss.mmm', () => {
    const date = new Date(2026, 0, 2, 9, 8, 7, 123);
    expect(formatChannelTimestamp(date)).toBe('09:08:07.123');
  });
});
