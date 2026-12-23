/** IDE 提交观察状态机的契约回归。 */
import { DshIdeSubmissionWatcher, type DshIdeSubmissionObservationHost } from '../dshIdeSubmissionWatcher';
import type {
  DshPendingSubmissionPlacement, DshSessionGenerationOwner, DshSubmissionObserver,
} from '../../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

/** 构造可主动触发消息广播的 IDE 通道。 */
function createHost(queue: unknown[] = [], messages: unknown[] = []): {
  host: DshIdeSubmissionObservationHost;
  emit(payload: unknown): void;
} {
  let listener: ((payload: unknown) => void) | undefined;
  return {
    host: {
      invoke: jest.fn(async channel => channel === 'queue:list' ? { queue } : { messages }),
      subscribeChat: callback => { listener = callback; return () => { listener = undefined; }; },
    },
    emit: payload => listener?.(payload),
  };
}

/** 构造一代仍存活的会话令牌。 */
function createOwner(sessionId = 'thread-1', live = true): DshSessionGenerationOwner {
  return { sessionId, isLive: () => live };
}

/** 构造只记录通知次数的观察者。 */
function createObserver(): jest.Mocked<DshSubmissionObserver> {
  return { accepted: jest.fn(), observed: jest.fn() };
}

const IMAGE_PART = {
  kind: 'image_ref', attachmentId: 'image-1', mimeType: 'image/png',
  sizeBytes: 12, width: 2, height: 3, relPath: 'images/a.png', sha256: 'a'.repeat(64),
};

describe('DshIdeSubmissionWatcher', () => {
  it('running 队列位置收到真实队列项后同时证明接受和观察', async () => {
    const { host, emit } = createHost();
    const watcher = new DshIdeSubmissionWatcher('thread-1', host);
    const observer = createObserver();
    watcher.watch({ requestId: 'request-1', placement: 'queued', observer, owner: createOwner() });

    emit({ threadId: 'thread-1', type: 'queue_update', queue: [
      { dshRequestId: 'request-1', parts: [IMAGE_PART] },
    ] });
    await Promise.resolve();

    expect(observer.accepted).toHaveBeenCalledTimes(1);
    expect(observer.observed).toHaveBeenCalledWith([{
      attachmentId: 'image-1', mediaType: 'image/png', bytes: 12, width: 2, height: 3,
    }]);
    watcher.dispose();
  });

  it('transcript 队列项只证明接受，必须等待持久用户消息才退休', async () => {
    const { host, emit } = createHost();
    const watcher = new DshIdeSubmissionWatcher('thread-1', host);
    const observer = createObserver();
    watcher.watch({ requestId: 'request-2', placement: 'transcript', observer, owner: createOwner() });

    emit({ threadId: 'thread-1', type: 'queue_update', queue: [
      { dshRequestId: 'request-2', parts: [IMAGE_PART] },
    ] });
    emit({ threadId: 'thread-1', type: 'queue_update', queue: [] });
    await Promise.resolve();

    expect(observer.accepted).toHaveBeenCalledTimes(1);
    expect(observer.observed).not.toHaveBeenCalled();

    watcher.observeMessages([{ role: 'user', dshRequestId: 'request-2', parts: [IMAGE_PART] }]);
    expect(observer.observed).toHaveBeenCalledTimes(1);
    watcher.dispose();
  });

  it('steering 与 transcript 使用同一持久入账门槛', async () => {
    const { host, emit } = createHost();
    const watcher = new DshIdeSubmissionWatcher('thread-1', host);
    const observer = createObserver();
    watcher.watch({ requestId: 'request-3', placement: 'steering', observer, owner: createOwner() });

    emit({ threadId: 'thread-1', type: 'queue_dispatched', queue: [] });
    await Promise.resolve();
    expect(observer.accepted).not.toHaveBeenCalled();
    expect(observer.observed).not.toHaveBeenCalled();
    watcher.dispose();
  });

  it('多个观察者共享终态，后加入者也能收到已证明的接受和观察', async () => {
    const { host, emit } = createHost();
    const watcher = new DshIdeSubmissionWatcher('thread-1', host);
    const first = createObserver();
    const second = createObserver();
    const owner = createOwner();
    const placement: DshPendingSubmissionPlacement = 'steering';
    watcher.watch({ requestId: 'request-4', placement, observer: first, owner });
    watcher.watch({ requestId: 'request-4', placement, observer: second, owner });

    watcher.accepted('request-4', 'steering');
    watcher.observeMessages([{ role: 'user', dshRequestId: 'request-4', parts: [] }]);
    const late = createObserver();
    watcher.watch({ requestId: 'request-4', placement, observer: late, owner });
    emit({ threadId: 'thread-1', type: 'queue_update', queue: [
      { dshRequestId: 'request-4', parts: [IMAGE_PART] },
    ] });

    for (const observer of [first, second, late]) {
      expect(observer.accepted).toHaveBeenCalledTimes(1);
      expect(observer.observed).toHaveBeenCalledTimes(1);
      expect(observer.observed).toHaveBeenCalledWith([]);
    }
    watcher.dispose();
  });

  it('相同 requestId 的不同展示位置拥有独立回执', () => {
    const watcher = new DshIdeSubmissionWatcher('thread-1', createHost().host);
    const queued = createObserver();
    const transcript = createObserver();
    const owner = createOwner();
    watcher.watch({ requestId: 'shared', placement: 'queued', observer: queued, owner });
    watcher.watch({ requestId: 'shared', placement: 'transcript', observer: transcript, owner });

    watcher.accepted('shared', 'queued');
    expect(queued.accepted).toHaveBeenCalledTimes(1);
    expect(transcript.accepted).not.toHaveBeenCalled();

    watcher.accepted('shared', 'transcript');
    expect(transcript.accepted).toHaveBeenCalledTimes(1);
    watcher.dispose();
  });

  it('同步订阅回调不会在观察器构造期间触发宿主查询', () => {
    const invoke = jest.fn();
    const unsubscribe = jest.fn();
    const host: DshIdeSubmissionObservationHost = {
      invoke,
      subscribeChat: callback => { callback({ threadId: 'thread-1', type: 'done' }); return unsubscribe; },
    };
    const watcher = new DshIdeSubmissionWatcher('thread-1', host);

    watcher.dispose();
    expect(invoke).not.toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('探测进行中的重复广播只排入一次补充调查', async () => {
    let release: ((value: unknown) => void) | undefined;
    let listener: ((payload: unknown) => void) | undefined;
    const invoke = jest.fn(() => new Promise(resolve => { release = resolve; }));
    const host: DshIdeSubmissionObservationHost = {
      invoke,
      subscribeChat: callback => { listener = callback; return () => undefined; },
    };
    const watcher = new DshIdeSubmissionWatcher('thread-1', host);
    watcher.watch({ requestId: 'coalesced', placement: 'transcript',
      observer: createObserver(), owner: createOwner() });
    listener?.({ threadId: 'thread-1', type: 'queue_update', queue: [] });
    listener?.({ threadId: 'thread-1', type: 'done' });
    expect(invoke).toHaveBeenCalledTimes(1);

    release?.({ queue: [] });
    await Promise.resolve();
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledTimes(2);
    watcher.dispose();
  });

  it('销毁后完成的探测不再通知或递归调查', async () => {
    let release: ((value: unknown) => void) | undefined;
    let listener: ((payload: unknown) => void) | undefined;
    const invoke = jest.fn(() => new Promise(resolve => { release = resolve; }));
    const watcher = new DshIdeSubmissionWatcher('thread-1', {
      invoke,
      subscribeChat: callback => { listener = callback; return () => undefined; },
    });
    const observer = createObserver();
    watcher.watch({ requestId: 'disposed', placement: 'transcript', observer, owner: createOwner() });
    listener?.({ threadId: 'thread-1', type: 'done' });
    watcher.dispose();
    release?.({ queue: [] });
    await Promise.resolve();
    await Promise.resolve();

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(observer.accepted).not.toHaveBeenCalled();
    expect(observer.observed).not.toHaveBeenCalled();
  });

  it('失效代际不得收到异步探测后的通知', async () => {
    let release: ((value: unknown) => void) | undefined;
    const host: DshIdeSubmissionObservationHost = {
      invoke: jest.fn(channel => channel === 'queue:list'
        ? new Promise(resolve => { release = resolve; })
        : Promise.resolve({ messages: [{ role: 'user', dshRequestId: 'request-5', parts: [] }] })),
    };
    let live = true;
    const watcher = new DshIdeSubmissionWatcher('thread-1', host);
    const observer = createObserver();
    watcher.watch({ requestId: 'request-5', placement: 'transcript', observer,
      owner: { sessionId: 'thread-1', isLive: () => live } });
    live = false;
    release?.({ queue: [] });
    await Promise.resolve();
    await Promise.resolve();

    expect(observer.accepted).not.toHaveBeenCalled();
    expect(observer.observed).not.toHaveBeenCalled();
    watcher.dispose();
  });
});
