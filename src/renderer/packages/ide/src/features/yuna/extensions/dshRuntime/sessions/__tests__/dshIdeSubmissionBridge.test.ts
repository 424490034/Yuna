/** IDE 后台提交桥的通道和身份契约回归。 */
import { DshIdeSubmissionBridge } from '../dshIdeSubmissionBridge';
import type { DshIdeSubmissionObservationHost } from '../dshIdeSubmissionWatcher';
import type { DshSessionGenerationOwner } from '../../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

/** 构造只实现 invoke 的观察宿主。 */
function createHost(invoke: jest.Mock): DshIdeSubmissionObservationHost {
  return { invoke };
}

/** 构造仍可发送的会话代际。 */
function createOwner(): DshSessionGenerationOwner {
  return { sessionId: 'thread-1', isLive: () => true };
}

describe('DshIdeSubmissionBridge', () => {
  it('显式 requestId 的并发提交只发送一次并共享成功结果', async () => {
    let release: ((value: unknown) => void) | undefined;
    const invoke = jest.fn(() => new Promise(resolve => { release = resolve; }));
    const bridge = new DshIdeSubmissionBridge({ sessionId: 'thread-1', host: createHost(invoke) });
    const request = { content: [{ type: 'text', text: 'hello' }], mode: 'queue' as const, placement: 'transcript' as const,
      signal: undefined, requestId: 'request-1', owner: createOwner() };

    const first = bridge.prompt(request);
    const second = bridge.prompt(request);
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledTimes(1);
    release?.({ ok: true });
    await expect(Promise.all([first, second])).resolves.toEqual([
      { ok: true, value: { accepted: true } }, { ok: true, value: { accepted: true } },
    ]);
    await expect(bridge.prompt(request)).resolves.toEqual({ ok: true, value: { accepted: true } });
    expect(invoke).toHaveBeenCalledWith('queue:enqueue', expect.objectContaining({
      threadId: 'thread-1', text: 'hello', dshRequestId: 'request-1',
      parts: [expect.objectContaining({ kind: 'text', text: 'hello' })],
    }));
    bridge.dispose();
  });

  it('相同 requestId 在不同展示位置各自发送并交付接受回执', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true });
    const bridge = new DshIdeSubmissionBridge({ sessionId: 'thread-1', host: createHost(invoke) });
    const owner = createOwner();
    const queued = { accepted: jest.fn(), observed: jest.fn() };
    const transcript = { accepted: jest.fn(), observed: jest.fn() };
    bridge.watcher.watch({ requestId: 'request-placement', placement: 'queued', observer: queued, owner });
    bridge.watcher.watch({ requestId: 'request-placement', placement: 'transcript', observer: transcript, owner });
    const content = [{ type: 'text', text: 'same id' }];

    await Promise.all([
      bridge.prompt({ content, mode: 'queue', placement: 'queued', signal: undefined,
        requestId: 'request-placement', owner }),
      bridge.prompt({ content, mode: 'queue', placement: 'transcript', signal: undefined,
        requestId: 'request-placement', owner }),
    ]);

    expect(invoke.mock.calls.filter(([channel]) => channel === 'queue:enqueue')).toHaveLength(2);
    expect(queued.accepted).toHaveBeenCalledTimes(1);
    expect(transcript.accepted).toHaveBeenCalledTimes(1);
    bridge.dispose();
  });

  it('失败不被成功去重命中，同一 requestId 可以显式重试', async () => {
    const invoke = jest.fn()
      .mockResolvedValueOnce({ ok: false, error: 'queue-rejected', message: 'busy' })
      .mockResolvedValueOnce({ ok: true });
    const bridge = new DshIdeSubmissionBridge({ sessionId: 'thread-1', host: createHost(invoke) });
    const request = { content: [{ type: 'text', text: 'retry' }], mode: 'queue' as const, placement: 'transcript' as const,
      signal: undefined, requestId: 'request-2', owner: createOwner() };

    await expect(bridge.prompt(request)).resolves.toEqual({ ok: false,
      error: { code: 'queue-rejected', message: 'busy' } });
    await expect(bridge.prompt(request)).resolves.toEqual({ ok: true, value: { accepted: true } });
    expect(invoke).toHaveBeenCalledTimes(2);
    bridge.dispose();
  });

  it('没有显式身份时不伪造本地 requestId', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true });
    const bridge = new DshIdeSubmissionBridge({ sessionId: 'thread-1', host: createHost(invoke) });
    await bridge.prompt({ content: [{ type: 'text', text: 'plain' }], mode: 'queue', placement: 'transcript',
      signal: undefined, requestId: undefined, owner: createOwner() });
    expect(invoke).toHaveBeenCalledWith('queue:enqueue', expect.objectContaining({ dshRequestId: undefined }));
    bridge.dispose();
  });

  it('steer 使用运行中通道并保留完整消息片段', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true });
    const bridge = new DshIdeSubmissionBridge({ sessionId: 'thread-1', host: createHost(invoke) });
    await bridge.prompt({ content: [{ type: 'text', text: 'change direction' }], mode: 'steer', placement: 'steering',
      signal: undefined, requestId: 'request-3', owner: createOwner() });
    expect(invoke).toHaveBeenCalledWith('chat:steer', expect.objectContaining({
      threadId: 'thread-1', dshRequestId: 'request-3', text: 'change direction',
    }));
    bridge.dispose();
  });

  it('图片保存回执不完整时拒绝提交且不进入队列', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, relPath: 'images/a.png', attachmentId: 'image-1',
      name: 'a.png', imageMeta: { mimeType: 'image/png', sizeBytes: 12, width: 2, height: 3, sha256: 'invalid' } });
    const bridge = new DshIdeSubmissionBridge({ sessionId: 'thread-1', host: createHost(invoke) });
    const result = await bridge.prompt({ content: [{ type: 'image', mediaType: 'image/png',
      data: 'YWJj', name: 'a.png' }], mode: 'queue', placement: 'transcript', signal: undefined,
      requestId: 'request-4', owner: createOwner() });

    expect(result).toMatchObject({ ok: false, error: { code: 'invalid-saved-image' } });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('workspace:saveAttachment', expect.any(Object));
    bridge.dispose();
  });

  it('发送前已取消或代际失效时没有宿主副作用', async () => {
    const invoke = jest.fn();
    const bridge = new DshIdeSubmissionBridge({ sessionId: 'thread-1', host: createHost(invoke) });
    const controller = new AbortController();
    controller.abort();
    await expect(bridge.prompt({ content: [{ type: 'text', text: 'stop' }], mode: 'queue', placement: 'transcript',
      signal: controller.signal, requestId: 'request-5', owner: createOwner() }))
      .resolves.toMatchObject({ ok: false, error: { code: 'aborted' } });
    await expect(bridge.prompt({ content: [{ type: 'text', text: 'stale' }], mode: 'queue', placement: 'transcript',
      signal: undefined, requestId: 'request-6',
      owner: { sessionId: 'thread-1', isLive: () => false } }))
      .resolves.toMatchObject({ ok: false, error: { code: 'session-generation-stale' } });
    expect(invoke).not.toHaveBeenCalled();
    bridge.dispose();
  });
});
