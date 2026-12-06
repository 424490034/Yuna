/**
 * @jest-environment jsdom
 */
/**
 * dshConfigFormsBridge 单元测试：ConfigForm 契约面（首读/revision 围栏/ops 路径写入）。
 *
 * 口径：官方 @deepseek-ai/dsh-client-ui-settings ConfigForm 契约——
 * mutate 带 expectedRevision 不符返回 false；set/unset 是 mutate 单字段糖；
 * 快照 status 从 loading 到 ready，writable 恒 true（IDE 插件配置无只读面）。
 */
describe('dshConfigFormsBridge', () => {
  let bindDshConfigFormsShell: typeof import('../dshConfigFormsBridge').bindDshConfigFormsShell;
  let getDshConfigFormsService: typeof import('../dshConfigFormsBridge').getDshConfigFormsService;
  let resetDshConfigFormsForTest: typeof import('../dshConfigFormsBridge').resetDshConfigFormsForTest;

  const PLUGIN_KEY = 'user:/tmp/plugins/demo';
  const INSTALL_DIR = '/tmp/plugins/demo';

  /** shell.invoke 记录（按 channel 分桶） */
  let invocations: Array<{ channel: string; args: unknown[] }>;

  /** 压入 getConfig 响应队列 */
  let getConfigResponses: Array<Record<string, unknown>>;

  /** saveConfig 响应（函数可按 draft 动态返回） */
  let saveConfigHandler: ((config: Record<string, unknown>) => Record<string, unknown>) | null;

  beforeAll(async () => {
    const mod = await import('../dshConfigFormsBridge');
    bindDshConfigFormsShell = mod.bindDshConfigFormsShell;
    getDshConfigFormsService = mod.getDshConfigFormsService;
    resetDshConfigFormsForTest = mod.resetDshConfigFormsForTest;
  });

  beforeEach(() => {
    resetDshConfigFormsForTest();
    invocations = [];
    getConfigResponses = [];
    saveConfigHandler = null;
    const fakeShell = {
      invoke: jest.fn(async (channel: string, ...args: unknown[]) => {
        invocations.push({ channel, args });
        if (channel === 'plugins:getConfig') {
          return getConfigResponses.shift() ?? { ok: false, error: 'no-stub' };
        }
        if (channel === 'plugins:saveConfig') {
          const config = (args[0] as { config: Record<string, unknown> }).config;
          if (saveConfigHandler) {
            return saveConfigHandler(config);
          }
          return { ok: true, values: config };
        }
        return { ok: false };
      }),
    };
    bindDshConfigFormsShell(fakeShell as unknown as NonNullable<Window['yunaShell']>);
  });

  it('shell 未绑定时服务为 undefined（插件自行降级只读）', async () => {
    resetDshConfigFormsForTest();
    expect(getDshConfigFormsService()).toBeUndefined();
  });

  it('订阅触发首读；快照从 loading 到 ready 且携带配置值', async () => {
    getConfigResponses.push({ ok: true, fields: [], values: { greeting: 'hi', nested: { a: 1 } } });
    const service = getDshConfigFormsService();
    expect(service).toBeDefined();
    const form = service!.get(PLUGIN_KEY);

    const snapshots: Array<{ status: string; value: Record<string, unknown> | undefined }> = [];
    const unsubscribe = form.subscribe(() => {
      const snap = form.getSnapshot();
      snapshots.push({ status: snap.status, value: snap.value });
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    unsubscribe();

    expect(form.getSnapshot().status).toBe('ready');
    expect(form.getSnapshot().value).toEqual({ greeting: 'hi', nested: { a: 1 } });
    expect(form.getSnapshot().writable).toBe(true);
    expect(form.getSnapshot().mode).toBe('host');
    // info 数据面走 plugins:getConfig，参数是 installDir（贡献键去 scope 前缀）
    expect(invocations.some((item) => item.channel === 'plugins:getConfig'
      && (item.args[0] as { installDir: string }).installDir === INSTALL_DIR)).toBe(true);
  });

  it('首读失败置 unavailable 且 mutate 拒绝', async () => {
    getConfigResponses.push({ ok: false, error: 'boom' });
    const service = getDshConfigFormsService();
    const form = service!.get(PLUGIN_KEY);
    form.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(form.getSnapshot().status).toBe('unavailable');
    await expect(form.mutate([{ op: 'set', path: ['a'], value: 1 }])).resolves.toBe(false);
  });

  it('revision 围栏：expectedRevision 不符返回 false，写入成功后 revision 递增', async () => {
    getConfigResponses.push({ ok: true, values: { count: 1 } });
    const service = getDshConfigFormsService();
    const form = service!.get(PLUGIN_KEY);
    form.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const baseRevision = form.getSnapshot().revision ?? 0;

    // info 过期 revision 拒绝（官方写入围栏语义）
    await expect(form.mutate([{ op: 'set', path: ['count'], value: 2 }], baseRevision + 99)).resolves.toBe(false);
    // info 匹配 revision 成功并递增
    await expect(form.mutate([{ op: 'set', path: ['count'], value: 2 }], baseRevision)).resolves.toBe(true);
    expect(form.getSnapshot().revision).toBe(baseRevision + 1);
    expect(form.getSnapshot().value?.count).toBe(2);
    // info 保存走 plugins:saveConfig 整包提交
    expect(invocations.some((item) => item.channel === 'plugins:saveConfig')).toBe(true);
  });

  it('ops 路径语义：嵌套 set 创建中间对象、unset 删除字段、空 path 整包替换', async () => {
    getConfigResponses.push({ ok: true, values: { keep: 'x', group: { inner: 1 } } });
    const service = getDshConfigFormsService();
    const form = service!.get(PLUGIN_KEY);
    form.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));

    await expect(form.mutate([
      { op: 'set', path: ['group', 'deep', 'leaf'], value: 'v' },
      { op: 'unset', path: ['group', 'inner'] },
    ])).resolves.toBe(true);
    const value = form.getSnapshot().value as Record<string, unknown>;
    expect((value.group as Record<string, unknown>).deep).toEqual({ leaf: 'v' });
    expect((value.group as Record<string, unknown>).inner).toBeUndefined();
    expect(value.keep).toBe('x');
  });

  it('set/unset 是 mutate 单字段糖；保存校验失败返回 false 不改快照', async () => {
    getConfigResponses.push({ ok: true, values: { name: 'a' } });
    saveConfigHandler = () => ({ ok: false, error: 'schema-invalid', errors: ['name 必填'] });
    const service = getDshConfigFormsService();
    const form = service!.get(PLUGIN_KEY);
    form.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const before = form.getSnapshot();

    await expect(form.set('name', 'b')).resolves.toBe(false);
    expect(form.getSnapshot().revision).toBe(before.revision);
    expect(form.getSnapshot().value?.name).toBe('a');
  });

  it('同一 entryId 共享 controller（官方 ConfigForms.get 语义）', async () => {
    const service = getDshConfigFormsService();
    const a = service!.get(PLUGIN_KEY);
    const b = service!.get(PLUGIN_KEY);
    expect(a).toBe(b);
    expect(service!.get('user:/other')).not.toBe(a);
  });
});
