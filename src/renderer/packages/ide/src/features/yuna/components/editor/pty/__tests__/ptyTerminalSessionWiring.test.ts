/**
 * 终端会话装配测试：订阅失败错误码透传（含无错误码时的兜底文案）与存活回放退出回调。
 */
import { wirePtyTerminalSession } from '../ptyTerminalSessionWiring';
import type { Terminal } from '@xterm/xterm';

/** 构造最小 xterm 替身（仅 write/onData 消费） */
function makeTerm(): Terminal {
  return {
    write: jest.fn(),
    onData: jest.fn(() => ({ dispose: () => undefined })),
  } as unknown as Terminal;
}

/** 构造装配依赖（shell 订阅返回可注入） */
function makeDeps(subscribeResponse: unknown) {
  const onSubscribeError = jest.fn();
  const onExit = jest.fn();
  const shell = {
    invoke: jest.fn(async () => subscribeResponse),
    subscribeTerminalSessionData: jest.fn(() => () => undefined),
    subscribeTerminalSessionExit: jest.fn(() => () => undefined),
  };
  const wiring = wirePtyTerminalSession({
    shell,
    sessionId: 's-1',
    term: makeTerm(),
    cwdRef: { current: '' },
    cwdRefreshTimerRef: { current: null },
    onExit,
    onSubscribeError,
  });
  return { wiring, onSubscribeError, onExit };
}

/** 等待订阅回放微任务队列排空 */
const flushSubscribe = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('wirePtyTerminalSession 订阅失败透传', () => {
  it('服务端错误码透传给 onSubscribeError', async () => {
    const { wiring, onSubscribeError } = makeDeps({ ok: false, error: 'session-not-found' });
    await flushSubscribe();
    expect(onSubscribeError).toHaveBeenCalledWith('session-not-found');
    wiring.disposeData();
    wiring.disposeSession();
  });

  it('响应畸形时回落兜底文案', async () => {
    const { wiring, onSubscribeError } = makeDeps({ ok: false });
    await flushSubscribe();
    expect(onSubscribeError).toHaveBeenCalledWith('unexpected-session-subscribe-response');
    wiring.disposeData();
    wiring.disposeSession();
  });

  it('订阅成功且 alive=false 时触发退出回调', async () => {
    const { wiring, onExit } = makeDeps({ ok: true, slice: { content: 'out', seq: 3, alive: false } });
    await flushSubscribe();
    expect(onExit).toHaveBeenCalled();
    wiring.disposeData();
    wiring.disposeSession();
  });
});
