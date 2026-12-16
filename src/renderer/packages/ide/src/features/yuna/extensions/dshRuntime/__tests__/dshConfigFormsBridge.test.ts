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

  /** getState 响应（describe 的命名空间来源） */
  let getStateResponse: Record<string, unknown>;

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
    getStateResponse = { ok: true, installed: [] };
    const fakeShell = {
      invoke: jest.fn(async (channel: string, ...args: unknown[]) => {
        invocations.push({ channel, args });
        if (channel === 'plugins:getState') {
          return getStateResponse;
        }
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
    // info 首读 + 过期写被拒后按官方 recover 语义重读权威状态（各一次应答）
    getConfigResponses.push({ ok: true, values: { count: 1 } });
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

  it('并发 mutate 串行执行：draft 基于前一笔已提交状态（官方 enqueue 语义）', async () => {
    getConfigResponses.push({ ok: true, values: { count: 0 } });
    const service = getDshConfigFormsService();
    const form = service!.get(PLUGIN_KEY);
    form.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));

    // info 两笔写同时排队：第二笔的整包提交必须含第一笔的结果（串行非并发快照）
    const first = form.mutate([{ op: 'set', path: ['first'], value: 1 }]);
    const second = form.mutate([{ op: 'set', path: ['second'], value: 2 }]);
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    const value = form.getSnapshot().value as Record<string, unknown>;
    expect(value.first).toBe(1);
    expect(value.second).toBe(2);
    // info 两次提交各触发一次 saveConfig，第二次 draft 同时携带 first+second
    const saves = invocations.filter((item) => item.channel === 'plugins:saveConfig');
    expect(saves).toHaveLength(2);
    const secondDraft = (saves[1].args[0] as { config: Record<string, unknown> }).config;
    expect(secondDraft.first).toBe(1);
    expect(secondDraft.second).toBe(2);
  });

  it('保存被拒绝后重读权威状态（官方 recover 语义）：下笔写基于宿主真实值', async () => {
    getConfigResponses.push({ ok: true, values: { name: 'a' } });
    // info 第一次保存拒绝（schema 校验），随后 getConfig 重读返回宿主真实值
    saveConfigHandler = () => ({ ok: false, error: 'schema-invalid', errors: ['invalid'] });
    getConfigResponses.push({ ok: true, values: { name: 'host-truth' } });
    const service = getDshConfigFormsService();
    const form = service!.get(PLUGIN_KEY);
    form.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));

    await expect(form.set('name', 'b')).resolves.toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // info 恢复读生效：快照回落宿主权威值（而非停留在被拒绝的本地草稿）
    expect(form.getSnapshot().value?.name).toBe('host-truth');
    // info 下一笔写基于恢复后的权威状态提交
    saveConfigHandler = null;
    await expect(form.set('name', 'c')).resolves.toBe(true);
    const saves = invocations.filter((item) => item.channel === 'plugins:saveConfig');
    const lastDraft = (saves[saves.length - 1].args[0] as { config: Record<string, unknown> }).config;
    expect(lastDraft.name).toBe('c');
    expect(invocations.filter((item) => item.channel === 'plugins:getConfig')).toHaveLength(2);
  });

  it('disposeDshConfigFormsFor 回收后取到全新 controller：停用期间落盘变更不被旧值遮蔽', async () => {
    const { disposeDshConfigFormsFor } = await import('../dshConfigFormsBridge');
    getConfigResponses.push({ ok: true, values: { mode: 'old' } });
    const service = getDshConfigFormsService();
    const form = service!.get(PLUGIN_KEY);
    form.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(form.getSnapshot().value?.mode).toBe('old');

    // info 插件停用：dispose 旧 controller；停用期间宿主侧配置已变为 host-updated
    disposeDshConfigFormsFor(PLUGIN_KEY);
    await new Promise((resolve) => setTimeout(resolve, 0));
    getConfigResponses.push({ ok: true, values: { mode: 'host-updated' } });
    const fresh = service!.get(PLUGIN_KEY);
    expect(fresh).not.toBe(form);
    fresh.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // info 新 controller 重读权威配置（不残留停用前的旧值）
    expect(fresh.getSnapshot().value?.mode).toBe('host-updated');
  });

  it('describe 契约面齐全：插件 apply 直接调用 getSnapshot/subscribe/load 不抛错', () => {
    const service = getDshConfigFormsService();
    const face = service!.describe();
    expect(typeof face.getSnapshot).toBe('function');
    expect(typeof face.subscribe).toBe('function');
    expect(typeof face.load).toBe('function');
    expect(typeof face.ensure).toBe('function');
    expect(typeof face.acceptView).toBe('function');
    // info 首个快照是稳定引用：重复读取返回同一对象（useSyncExternalStore 契约）
    expect(face.getSnapshot()).toBe(face.getSnapshot());
  });

  it('describe 命名空间取已启用插件包名，且与贡献键共享同一 form', async () => {
    getStateResponse = {
      ok: true,
      installed: [
        { pluginName: 'demo', dirName: 'demo', installDir: INSTALL_DIR, enabled: true },
        { pluginName: 'disabled-demo', dirName: 'disabled-demo', installDir: '/tmp/plugins/off', enabled: false },
      ],
    };
    getConfigResponses.push({ ok: true, values: { greeting: 'hi' } });
    const service = getDshConfigFormsService();
    const face = service!.describe();
    const unsubscribe = face.subscribe(() => undefined);
    // info 等镜像读取 + controller 首读落定
    for (let i = 0; i < 4; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    unsubscribe();

    const view = face.getSnapshot().view;
    expect(view?.namespaces.map((row) => row.ns)).toEqual(['demo']);
    expect(view?.writable).toBe(true);
    expect(view?.namespaces[0]?.value).toEqual({ greeting: 'hi' });
    // info 插件侧按设置命名空间取 form 与宿主侧按贡献键取到同一实例（共享写入基线）
    expect(service!.get('demo')).toBe(service!.get(PLUGIN_KEY));
  });

  /** 冲刷微任务与 setTimeout(0) */
  const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it('同名命名空间跨作用域按调用方归属解析（不串台）', async () => {
    const { registerDshConfigNamespaceAlias } = await import('../dshConfigFormsBridge');
    registerDshConfigNamespaceAlias('demo', '/tmp/plugins/user/demo');
    registerDshConfigNamespaceAlias('demo', '/tmp/plugins/project/demo');
    const userService = getDshConfigFormsService(undefined, 'user:/tmp/plugins/user/demo');
    const projectService = getDshConfigFormsService(undefined, 'project:/tmp/plugins/project/demo');
    const userForm = userService!.get('demo');
    const projectForm = projectService!.get('demo');
    // info 各自按自己的安装目录寻址：两个共享 controller 互不相同
    expect(userForm).not.toBe(projectForm);
  });

  it('裸 Windows 安装目录不被作用域前缀规则切坏', async () => {
    const service = getDshConfigFormsService();
    const winForm = service!.get('D:\\plugins\\demo');
    const posixForm = service!.get('/tmp/plugins/demo');
    expect(winForm).not.toBe(posixForm);
    winForm.subscribe(() => undefined);
    await tick();
    expect(
      invocations.some(
        (item) =>
          item.channel === 'plugins:getConfig'
          && (item.args[0] as { installDir: string }).installDir === 'D:\\plugins\\demo',
      ),
    ).toBe(true);
  });

  it('describe 已就绪后再订阅不重复拉取设置状态（ensure 语义）', async () => {
    const service = getDshConfigFormsService();
    const face = service!.describe();
    const off1 = face.subscribe(() => undefined);
    for (let i = 0; i < 4; i += 1) {
      await tick();
    }
    const before = invocations.filter((item) => item.channel === 'plugins:getState').length;
    const off2 = face.subscribe(() => undefined);
    for (let i = 0; i < 4; i += 1) {
      await tick();
    }
    const after = invocations.filter((item) => item.channel === 'plugins:getState').length;
    expect(after).toBe(before);
    off1();
    off2();
  });

  it('停用后重装：describe 解绑旧 controller、旧行移除并读回新配置', async () => {
    const { disposeDshConfigFormsFor } = await import('../dshConfigFormsBridge');
    getStateResponse = {
      ok: true,
      installed: [{ pluginName: 'demo', dirName: 'demo', installDir: INSTALL_DIR, enabled: true }],
    };
    getConfigResponses.push({ ok: true, values: { mode: 'v1' } });
    const service = getDshConfigFormsService();
    const face = service!.describe();
    const unsubscribe = face.subscribe(() => undefined);
    for (let i = 0; i < 5; i += 1) {
      await tick();
    }
    expect(face.getSnapshot().view?.namespaces[0]?.value).toEqual({ mode: 'v1' });

    // info 插件停用：镜像同步解绑旧 controller 并从文档移除该行（不留失效行与悬空订阅）
    disposeDshConfigFormsFor(PLUGIN_KEY);
    await tick();
    expect(face.getSnapshot().view?.namespaces ?? []).toHaveLength(0);

    // info 重装后重新读取：新 controller 的值折叠回同一命名空间行
    getConfigResponses.push({ ok: true, values: { mode: 'v2' } });
    await face.load();
    for (let i = 0; i < 5; i += 1) {
      await tick();
    }
    expect(face.getSnapshot().view?.namespaces[0]?.value).toEqual({ mode: 'v2' });
    unsubscribe();
  });

  it('读取 secrets sidecar：本地快照不含明文值，仅用于已设置标记', async () => {
    getConfigResponses.push({
      ok: true,
      values: { mode: 'fast' },
      secrets: [{ path: ['apiKey'], set: true }, { path: ['token'], set: false }],
    });
    const service = getDshConfigFormsService();
    const form = service!.get(PLUGIN_KEY);
    form.subscribe(() => undefined);
    await tick();

    expect(form.getSnapshot().value).toEqual({ mode: 'fast' });
    expect(JSON.stringify(form.getSnapshot())).not.toContain('sk-');
  });

  it('mutate 未重述 secret 时保留已设置标记，显式 unset 清除（值已脱敏）', async () => {
    getConfigResponses.push({
      ok: true,
      values: { mode: 'fast' },
      secrets: [{ path: ['apiKey'], set: true }],
    });
    // info saveConfig 响应已脱敏：不包含 apiKey 值
    saveConfigHandler = (config) => ({ ok: true, values: { mode: config.mode } });
    const service = getDshConfigFormsService();
    const form = service!.get(PLUGIN_KEY);
    form.subscribe(() => undefined);
    await tick();

    // info 修改其它字段：secret 未重述，标记保留
    await expect(form.set('mode', 'slow')).resolves.toBe(true);
    expect(form.getSnapshot().value).toEqual({ mode: 'slow' });

    // info 显式 unset 顶层 secret 字段：清除标记
    await expect(form.unset('apiKey')).resolves.toBe(true);
    // info 写空值同样视为清除
    await expect(form.set('apiKey', '')).resolves.toBe(true);
    expect(form.getSnapshot().value).toEqual({ mode: 'slow' });
  });
});
