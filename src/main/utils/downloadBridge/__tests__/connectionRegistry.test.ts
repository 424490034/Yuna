import type { WebSocket } from 'ws';

import { BridgeConnectionRegistry } from '../connectionRegistry';

/** 构造可记录发送的伪 WebSocket */
function makeSocket(open = true) {
  return {
    OPEN: 1,
    readyState: open ? 1 : 3,
    send: jest.fn(),
    close: jest.fn(),
  } as unknown as WebSocket & { send: jest.Mock };
}

describe('BridgeConnectionRegistry.sendToAll', () => {
  it('向所有已打开连接广播并返回送达数', () => {
    const registry = new BridgeConnectionRegistry();
    const first = makeSocket();
    const second = makeSocket();
    const closed = makeSocket(false);
    registry.add('a', first);
    registry.add('b', second);
    registry.add('c', closed);

    const sent = registry.sendToAll({ type: 'reload' });

    expect(sent).toBe(2);
    expect(first.send).toHaveBeenCalledWith('{"type":"reload"}');
    expect(second.send).toHaveBeenCalledWith('{"type":"reload"}');
    expect(closed.send).not.toHaveBeenCalled();
  });
});
