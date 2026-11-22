import {
  AGENT_MESH_KIND,
  AGENT_MESH_ROOM_KEY,
  AGENT_MESH_VERSION,
  formatPeerAddress,
  lineReader,
  parsePeerAddress,
} from './meshProtocolCore';

describe('meshProtocolCore', () => {
  it('协议常量稳定（kind/version/room key）', () => {
    expect(AGENT_MESH_KIND).toBe('agents');
    expect(AGENT_MESH_VERSION).toBe(2);
    expect(AGENT_MESH_ROOM_KEY).toBe('room');
  });

  it('parsePeerAddress：纯 pid 与 pid/id', () => {
    expect(parsePeerAddress('1234')).toEqual({ pid: 1234 });
    expect(parsePeerAddress('1234/agent-1')).toEqual({ pid: 1234, id: 'agent-1' });
    expect(parsePeerAddress('9/main')).toEqual({ pid: 9, id: 'main' });
  });

  it('parsePeerAddress：本地 id 与非法地址返回 undefined', () => {
    expect(parsePeerAddress('main')).toBeUndefined();
    expect(parsePeerAddress('thread-abc')).toBeUndefined();
    expect(parsePeerAddress('thread-abc/agent-1')).toBeUndefined();
    expect(parsePeerAddress('0')).toBeUndefined();
    expect(parsePeerAddress('12/ bad')).toBeUndefined();
  });

  it('formatPeerAddress 与 parsePeerAddress 往返一致', () => {
    expect(formatPeerAddress({ pid: 42 })).toBe('42');
    expect(formatPeerAddress({ pid: 42, id: 'sub-1' })).toBe('42/sub-1');
    expect(parsePeerAddress(formatPeerAddress({ pid: 7, id: 'a.b_c-d' }))).toEqual({ pid: 7, id: 'a.b_c-d' });
  });

  it('lineReader：跨块拼接、跳过空行与坏行', () => {
    const messages: unknown[] = [];
    const feed = lineReader((message) => messages.push(message));
    feed(Buffer.from('{"t":"pe'));
    feed(Buffer.from('er"}\n\nnot-json\n{"t":"roster"}\n'));
    expect(messages).toEqual([{ t: 'peer' }, { t: 'roster' }]);
  });

  it('lineReader：UTF-8 多字节字符跨块不乱码', () => {
    const messages: unknown[] = [];
    const feed = lineReader((message) => messages.push(message));
    const line = Buffer.from(`${JSON.stringify({ body: '中文消息' })}\n`, 'utf8');
    feed(line.subarray(0, 5));
    feed(line.subarray(5));
    expect(messages).toEqual([{ body: '中文消息' }]);
  });
});
