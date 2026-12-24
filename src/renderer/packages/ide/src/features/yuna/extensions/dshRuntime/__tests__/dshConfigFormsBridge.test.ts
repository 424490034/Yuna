/**
 * @jest-environment jsdom
 */
/**
 * DSH configForms 桥测试：refresh/revision 推进、降级 service（shell 缺位）、共享 controller。
 */
import { bindDshConfigFormsShell, getDshConfigFormsService, resetDshConfigFormsForTest } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshConfigFormsBridge';

/** 平台 shell 最小接口 */
type ShellApi = NonNullable<Parameters<typeof bindDshConfigFormsShell>[0]>;

/** 构造假 shell（plugins:getConfig 应答可编程：每次调用动态读取 getter） */
function makeFakeShell(read: () => Record<string, unknown>): ShellApi {
  return {
    invoke: async (channel: string): Promise<unknown> => {
      if (channel === 'plugins:getConfig') {
        return { ok: true, values: read() };
      }
      return { ok: false };
    },
  } as unknown as ShellApi;
}

describe('dshConfigFormsBridge', () => {
  afterEach(() => {
    resetDshConfigFormsForTest();
  });

  it('refresh() 重读权威配置并推进 revision（mnemon 订阅消费面）', async () => {
    let authoritative = { title: 'v1' };
    bindDshConfigFormsShell(makeFakeShell(() => authoritative));
    const service = getDshConfigFormsService();
    expect(service).toBeDefined();
    const form = service!.get('user:dir-a');
    // info 首读推进 revision（首读即数据面变化）
    const first = form.getSnapshot();
    expect(first.status).toBe('loading');
    await form.refresh();
    const ready = form.getSnapshot();
    expect(ready.status).toBe('ready');
    expect(ready.value).toEqual({ title: 'v1' });
    // info 权威值变化后 refresh：revision 递增、值随权威更新、订阅者收到通知
    authoritative = { title: 'v2' };
    let notified = 0;
    const off = form.subscribe(() => {
      notified += 1;
    });
    const beforeRevision = form.getSnapshot().revision;
    await form.refresh();
    const after = form.getSnapshot();
    expect(after.revision).toBeGreaterThan(beforeRevision ?? 0);
    expect(after.value).toEqual({ title: 'v2' });
    expect(notified).toBeGreaterThan(0);
    off();
  });

  it('shell 缺位返回降级 service：unavailable 快照、mutate false、refresh 空操作', async () => {
    // info 未 bind shell、无 fallback：getDshConfigFormsService 走降级分支
    const service = getDshConfigFormsService(null);
    expect(service).toBeDefined();
    const form = service!.get('user:dir-b');
    const snapshot = form.getSnapshot();
    expect(snapshot.status).toBe('unavailable');
    expect(snapshot.writable).toBe(false);
    await expect(form.set('k', 1)).resolves.toBe(false);
    await expect(form.refresh()).resolves.toBeUndefined();
    // info 同 entryId 复用同一降级实例（官方 get 共享语义）
    expect(service!.get('user:dir-b')).toBe(form);
  });

  it('get 同 entryId 共享 controller；不同 entryId 各自独立', () => {
    bindDshConfigFormsShell(makeFakeShell(() => ({ a: 1 })));
    const service = getDshConfigFormsService();
    const formA = service!.get('user:dir-c');
    expect(service!.get('user:dir-c')).toBe(formA);
    expect(service!.get('user:dir-d')).not.toBe(formA);
  });
});
