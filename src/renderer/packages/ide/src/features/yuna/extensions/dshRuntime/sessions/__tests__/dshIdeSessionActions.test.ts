/** DSH 公开 Session 动作对主进程能力的严格适配回归。 */
import { DshIdeSessionActions } from '../dshIdeSessionActions';
import type { DshSessionGenerationOwner } from '../../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

/** 构造指定代际状态的会话所有权令牌。 */
function owner(isLive: () => boolean = () => true): DshSessionGenerationOwner {
  return { sessionId: 'thread-1', isLive };
}

/** 构造只暴露真实 IPC invoke 的宿主。 */
function actions(invoke: jest.Mock): DshIdeSessionActions {
  return new DshIdeSessionActions('thread-1', { invoke });
}

describe('DshIdeSessionActions', () => {
  it('调用前代际已经失效时不触达任何通道', async () => {
    const invoke = jest.fn();
    await expect(actions(invoke).cancel(owner(() => false))).resolves.toEqual({
      ok: false,
      error: { code: 'session-generation-stale', message: 'session generation is no longer live' },
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('等待通道期间跨代际后拒绝迟到结果', async () => {
    let live = true;
    const invoke = jest.fn(async () => {
      live = false;
      return { ok: true };
    });
    await expect(actions(invoke).cancel(owner(() => live))).resolves.toMatchObject({
      ok: false, error: { code: 'session-generation-stale' },
    });
  });

  it('取消保留主进程业务错误并只接受明确成功响应', async () => {
    const failure = jest.fn().mockResolvedValue({
      ok: false, error: 'session-busy', message: 'active request owns the session',
    });
    await expect(actions(failure).cancel(owner())).resolves.toEqual({
      ok: false, error: { code: 'session-busy', message: 'active request owns the session' },
    });

    const malformed = jest.fn().mockResolvedValue({ ok: true, accepted: false });
    await expect(actions(malformed).cancel(owner())).resolves.toMatchObject({
      ok: false, error: { code: 'invalid-cancel-response' },
    });
  });

  it('重命名逐字保留持久化标题与事件序号', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, title: '  新标题  ', seq: 17 });
    await expect(actions(invoke).rename('  新标题  ', owner())).resolves.toEqual({
      ok: true, value: { title: '  新标题  ', seq: 17 },
    });
    expect(invoke).toHaveBeenCalledWith('threads:rename', 'thread-1', '  新标题  ');

    invoke.mockResolvedValue({ ok: true, title: '新标题', seq: -1 });
    await expect(actions(invoke).rename('新标题', owner())).resolves.toMatchObject({
      ok: false, error: { code: 'invalid-rename-response' },
    });
  });

  it('队列编辑只接受非空纯文本块并拒绝未知字段与附件块', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, accepted: true });
    const dispatcher = actions(invoke);
    await expect(dispatcher.updateQueue('item-1', {
      kind: 'edit', content: [{ type: 'text', text: '修订' }],
    }, owner())).resolves.toEqual({ ok: true, value: { accepted: true } });
    expect(invoke).toHaveBeenCalledWith('queue:update', {
      threadId: 'thread-1', itemId: 'item-1',
      action: { kind: 'edit', content: [{ type: 'text', text: '修订' }] },
    });

    invoke.mockClear();
    await expect(dispatcher.updateQueue('item-1', {
      kind: 'edit', content: [{ type: 'image', mediaType: 'image/png', data: 'AA==' }],
    }, owner())).resolves.toMatchObject({ ok: false, error: { code: 'gateway/bad-request' } });
    await expect(dispatcher.updateQueue('item-1', { kind: 'remove', force: true }, owner()))
      .resolves.toMatchObject({ ok: false, error: { code: 'gateway/bad-request' } });
    await expect(dispatcher.updateQueue('item-1', {
      kind: 'edit', content: [{ type: 'text', text: '   ' }],
    }, owner())).resolves.toMatchObject({ ok: false, error: { code: 'gateway/bad-request' } });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('读取附件严格校验引用、标准 base64、真实字节数与类型', async () => {
    const attachment = {
      attachmentId: 'attachment-1', bytes: 1, mediaType: 'image/png',
      width: 1, height: 1, name: 'pixel.png',
    };
    const invoke = jest.fn().mockResolvedValue({ ok: true, attachment, data: 'AQ==' });
    await expect(actions(invoke).readAttachment(attachment, owner())).resolves.toEqual({
      ok: true, value: { attachment, data: new Uint8Array([1]) },
    });

    invoke.mockResolvedValue({ ok: true, attachment, data: 'AR==' });
    await expect(actions(invoke).readAttachment(attachment, owner())).resolves.toMatchObject({
      ok: false, error: { code: 'invalid-attachment-response' },
    });
    invoke.mockResolvedValue({ ok: true, attachment: { ...attachment, mediaType: 'image/jpeg' }, data: 'AQ==' });
    await expect(actions(invoke).readAttachment(attachment, owner())).resolves.toMatchObject({
      ok: false, error: { code: 'invalid-attachment-response' },
    });
  });

  it('命令保留未匹配与失败语义并拒绝缺字段或附加字段响应', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true, matched: false });
    const dispatcher = actions(invoke);
    await expect(dispatcher.command('/未知 原空白', owner())).resolves.toEqual({
      ok: true, value: { matched: false },
    });
    expect(invoke).toHaveBeenCalledWith('dsh:executeSessionCommand', {
      threadId: 'thread-1', line: '/未知 原空白',
    });

    invoke.mockResolvedValue({ ok: false, error: 'session-command-failed', message: 'handler failed' });
    await expect(dispatcher.command('/bad', owner())).resolves.toEqual({
      ok: false, error: { code: 'session-command-failed', message: 'handler failed' },
    });
    invoke.mockResolvedValue({ ok: true, matched: true, extra: true });
    await expect(dispatcher.command('/bad', owner())).resolves.toMatchObject({
      ok: false, error: { code: 'invalid-command-response' },
    });
  });
});
