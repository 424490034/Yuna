/**
 * cua_flow 内嵌程序的离线回归：用假 CUA 验证定位、动作、回读、等待与错误停止。
 */
import vm from 'node:vm';
import { CUA_FLOW_PROGRAM_SOURCE } from '../cuaFlowProgramSource';

/** cua_flow 程序返回的结果子集 */
interface FlowResult {
  status?: string;
  summary?: string;
  frame?: string | null;
  guard?: string;
  tree?: string;
  changed?: boolean;
  outputTruncated?: boolean;
  treeTruncated?: boolean;
  already?: boolean;
  windowClosed?: boolean;
  receipts?: string[];
  completed?: {
    fields?: Array<[string, string]>;
    checks?: Array<[string, string]>;
    choices?: Array<[string, string]>;
    path?: string[];
    keys?: string[];
  };
  diffCounts?: { added: number; changed: number; removed: number; unchanged: number };
  counts?: { considered: number; matched: number; returned: number };
  platform?: string;
  sessionLocked?: boolean;
}

/** 内嵌程序函数签名 */
type FlowProgram = (cua: unknown, args: Record<string, unknown>) => Promise<FlowResult>;

/** 每次测试独立的程序环境 */
interface ProgramEnv {
  run: FlowProgram;
  /** 内嵌程序写入的环境全局 */
  globals: Record<string, unknown>;
}

/**
 * 在独立 VM 环境加载内嵌程序，避免用例之间共享窗口上限或连接缓存。
 *
 * @returns 可调用的程序与隔离全局
 */
function loadProgram(): ProgramEnv {
  // 宿主定时器不在新 VM 上下文里，显式注入以支持轮询等待。
  const globals: Record<string, unknown> = { setTimeout, clearTimeout };
  vm.runInNewContext(`this.runFlowProgram = (${CUA_FLOW_PROGRAM_SOURCE});`, globals);
  return { run: globals.runFlowProgram as FlowProgram, globals };
}

/** 可控的 WinForms 风格测试窗口状态 */
interface FixtureState {
  /** 主标题字段内容 */
  name: string;
  /** 备注字段内容 */
  note: string;
  /** 是否勾选启用日志 */
  log: boolean;
  /** 下拉框当前选项 */
  choice: 'A' | 'B';
  /** 是否只在展开后才暴露选项行（模拟真实 WinForms 下拉框） */
  collapsedOptions: boolean;
  /** 下拉框当前是否展开 */
  comboExpanded: boolean;
  /** 是否已触发保存按钮 */
  submitted: boolean;
  /** 是否出现重复名称字段 */
  duplicateName: boolean;
  /** 是否出现重复保存按钮 */
  duplicateSave: boolean;
  /** 是否模拟写入回读不一致 */
  ignoreNameWrite: boolean;
  /** 保存按钮是否真的改变界面 */
  saveChangesView: boolean;
  /** 额外按钮节点数（用于 observe 截断） */
  extraButtons: number;
  /** setValue 调用次数 */
  setCalls: number;
  /** invoke 调用次数 */
  invokeCalls: number;
  /** 选中的退出按钮调用次数 */
  chooseCalls: number;
  /** 最后发送的按键 */
  keys: string[];
  /** 最近一次动作的 frame 计数 */
  revision: number;
}

/**
 * 构造一份可变的窗口假数据
 *
 * @param overrides 单项覆盖
 * @returns 测试窗口状态
 */
function createFixture(overrides: Partial<FixtureState> = {}): FixtureState {
  return {
    name: 'Ada',
    note: '',
    log: false,
    choice: 'A',
    collapsedOptions: false,
    comboExpanded: false,
    submitted: false,
    duplicateName: false,
    duplicateSave: false,
    ignoreNameWrite: false,
    saveChangesView: true,
    extraButtons: 0,
    setCalls: 0,
    invokeCalls: 0,
    chooseCalls: 0,
    keys: [],
    revision: 0,
    ...overrides,
  };
}

/** 构造一个遵循 Windows 树行格式的假 CUA，动作会改变同一份状态与树 */
function createFakeCua(state: FixtureState): unknown {
  /** 当前行的 name/value 转义 */
  const quote = (text: string): string => JSON.stringify(text);
  /** 把状态渲染成 CUA 的树文本 */
  const renderTree = (): string => {
    const lines = ['- [root] Window "Fixture Window"'];
    lines.push(`  - [name-1] Edit valueWritable=true "名称" = ${quote(state.name)} patterns=["Value"]`);
    if (state.duplicateName) {
      lines.push('  - [name-2] Edit valueWritable=true "名称" = "副本" patterns=["Value"]');
    }
    lines.push(`  - [note-1] Edit valueWritable=true "备注" = ${quote(state.note)} patterns=["Value"]`);
    lines.push(
      `  - [log-1] CheckBox "启用日志" = ${quote(String(state.log))} patterns=["Toggle"]`,
    );
    lines.push(
      `  - [choice-1] ComboBox ${state.collapsedOptions ? (state.comboExpanded ? 'expanded=true ' : 'expanded=false ') : ''}"选项" = ${quote(state.choice)} patterns=["ExpandCollapse", "Selection"]`,
    );
    if (!state.collapsedOptions || state.comboExpanded) {
      lines.push(
        `    - [opt-a] ListItem "A" ${state.choice === 'A' ? 'selected=true ' : ''}patterns=["SelectionItem"]`,
      );
      lines.push(
        `    - [opt-b] ListItem "B" ${state.choice === 'B' ? 'selected=true ' : ''}patterns=["SelectionItem"]`,
      );
    }
    lines.push('  - [save-1] Button "保存" patterns=["Invoke"]');
    if (state.duplicateSave) {
      lines.push('  - [save-2] Button "保存" patterns=["Invoke"]');
    }
    for (let index = 0; index < state.extraButtons; index += 1) {
      lines.push(`  - [extra-${index}] Button "额外按钮 ${index}" patterns=["Invoke"]`);
    }
    if (state.submitted) {
      lines.push('  - [receipt-1] Text "已保存"');
    }
    return lines.join('\n');
  };
  /** 每次动作递增修订号以保证空树时也有可辨识变化 */
  const touch = (): void => {
    state.revision += 1;
  };
  /** 假窗口对象 */
  const window = {
    windowId: 'win-1',
    async getAccessibilityTree(): Promise<string> {
      return renderTree();
    },
    async setValue(id: string, value: string): Promise<{ dispatched: boolean }> {
      state.setCalls += 1;
      if (id === 'name-1' && !state.ignoreNameWrite) state.name = value;
      if (id === 'note-1') state.note = value;
      touch();
      return { dispatched: true };
    },
    async invoke(id: string): Promise<{ dispatched: boolean }> {
      state.invokeCalls += 1;
      if (id === 'save-1' || id === 'save-2') {
        if (state.saveChangesView) state.submitted = true;
      }
      touch();
      return { dispatched: true };
    },
    async click(id: string): Promise<{ dispatched: boolean }> {
      state.invokeCalls += 1;
      if (id === 'save-1' || id === 'save-2') state.submitted = true;
      touch();
      return { dispatched: true };
    },
    async performAction(id: string, action: string): Promise<{ dispatched: boolean }> {
      if (id === 'log-1' && action === 'Toggle.Toggle') {
        state.log = !state.log;
        touch();
        return { dispatched: true };
      }
      if (id === 'choice-1' && action === 'ExpandCollapse.Expand') {
        state.comboExpanded = true;
        touch();
        return { dispatched: true };
      }
      if ((id === 'opt-a' || id === 'opt-b') && action === 'SelectionItem.Select') {
        state.choice = id === 'opt-a' ? 'A' : 'B';
        state.chooseCalls += 1;
        touch();
        return { dispatched: true };
      }
      return { dispatched: false };
    },
    async pressKey(key: string, modifiers: string[]): Promise<{ dispatched: boolean }> {
      state.keys.push([...modifiers, key].join('+'));
      touch();
      return { dispatched: true };
    },
  };
  /** 假应用对象 */
  const app = {
    async getWindows(): Promise<
      Array<{ windowId: string; title: string; bounds: Record<string, number>; isOnScreen: boolean }>
    > {
      return [
        {
          windowId: 'win-1',
          title: 'Fixture Window',
          bounds: { x: 0, y: 0, width: 400, height: 300 },
          isOnScreen: true,
        },
      ];
    },
    getWindow(windowId: string): unknown {
      return windowId === 'win-1' ? window : undefined;
    },
  };
  return {
    async getCapabilities(): Promise<Record<string, unknown>> {
      return {
        platform: 'windows',
        sessionLocked: false,
        systemInput: true,
        keyboard: ['window'],
        methods: ['getApp'],
      };
    },
    async getApp(selector: string): Promise<unknown> {
      if (selector !== 'fixture.exe' && selector !== 'Fixture Window') {
        throw new Error('APP_NOT_FOUND: fixture');
      }
      return app;
    },
    async findApps(): Promise<unknown[]> {
      return [{ displayName: 'Fixture Window', id: 'fixture.exe' }];
    },
  };
}

describe('cua_flow 内嵌程序', () => {
  it('observe 返回过滤后的树，同 frame 只回 unchanged，diff 回变化行', async () => {
    const state = createFixture();
    const env = loadProgram();
    const cua = createFakeCua(state);
    const first = await env.run(cua, {
      op: 'observe',
      app: 'fixture.exe',
      query: '名称|保存',
      interactiveOnly: true,
    });
    expect(first.status).toBe('observed');
    expect(first.frame).toBeTruthy();
    expect(first.tree).toContain('名称');
    expect(first.tree).toContain('保存');
    expect(first.tree).not.toContain('启用日志');
    expect(first.counts?.matched).toBe(2);

    const same = await env.run(cua, {
      op: 'observe',
      app: 'fixture.exe',
      frame: first.frame,
      query: '名称|保存',
      interactiveOnly: true,
    });
    expect(same.status).toBe('unchanged');
    expect(same.tree).toBeUndefined();

    state.name = 'Grace';
    const diff = await env.run(cua, {
      op: 'observe',
      app: 'fixture.exe',
      frame: first.frame,
      diff: true,
      query: '名称',
      interactiveOnly: true,
    });
    expect(diff.status).toBe('observed');
    expect(diff.changed).toBe(true);
    expect(diff.diffCounts?.changed).toBe(1);
    expect(diff.tree).toContain('~');
    expect(diff.tree).toContain('Grace');
  });

  it('apply 一次完成字段、勾选、选择、提交、回执与回读', async () => {
    const state = createFixture();
    const env = loadProgram();
    const cua = createFakeCua(state);
    const result = await env.run(cua, {
      op: 'apply',
      app: 'fixture.exe',
      fields: [['名称', 'Grace'], ['备注', '由批量流程写入']],
      checks: [{ name: '启用日志' }],
      choices: [{ name: '选项', value: 'B' }],
      submit: '保存',
      until: '已保存',
      timeoutMs: 800,
    });
    expect(result.status).toBe('matched');
    expect(state.name).toBe('Grace');
    expect(state.note).toBe('由批量流程写入');
    expect(state.log).toBe(true);
    expect(state.choice).toBe('B');
    expect(state.submitted).toBe(true);
    expect(state.setCalls).toBe(2);
    expect(state.invokeCalls).toBe(1);
    expect(state.chooseCalls).toBe(1);
    expect(result.completed?.fields).toEqual([
      ['名称', 'set'],
      ['备注', 'set'],
    ]);
    expect(result.completed?.checks).toEqual([['启用日志', 'checked']]);
    expect(result.completed?.choices).toEqual([['选项', 'B']]);
    expect(result.receipts).toEqual(['已保存']);
    expect(result.summary).toContain('完成条件');
  });

  it('写入回读不一致立即停止，不提交后续动作', async () => {
    const state = createFixture({ ignoreNameWrite: true });
    const env = loadProgram();
    const cua = createFakeCua(state);
    const result = await env.run(cua, {
      op: 'apply',
      app: 'fixture.exe',
      fields: [['名称', 'Grace']],
      submit: '保存',
      timeoutMs: 100,
    });
    expect(result.status).toBe('value-mismatch');
    expect(result.summary).toContain('回读不一致');
    expect(state.setCalls).toBe(1);
    expect(state.invokeCalls).toBe(0);
    expect(state.submitted).toBe(false);
    expect(result.completed?.fields).toEqual([]);
  });

  it('choices 会自动展开折叠的下拉框并回读控件值确认选择', async () => {
    const state = createFixture({ collapsedOptions: true });
    const env = loadProgram();
    const cua = createFakeCua(state);
    const result = await env.run(cua, {
      op: 'apply',
      app: 'fixture.exe',
      choices: [{ name: '选项', value: 'B' }],
      timeoutMs: 100,
    });
    expect(result.status).toBe('done');
    expect(state.comboExpanded).toBe(true);
    expect(state.choice).toBe('B');
    expect(state.chooseCalls).toBe(1);
    expect(result.completed?.choices).toEqual([['选项', 'B']]);
  });

  it('字段名或按钮有歧义时停止，不发送任何输入', async () => {
    const ambiguousField = createFixture({ duplicateName: true });
    const env = loadProgram();
    const result = await env.run(createFakeCua(ambiguousField), {
      op: 'apply',
      app: 'fixture.exe',
      fields: [['名称', 'Grace']],
    });
    expect(result.status).toBe('field-ambiguous');
    expect(ambiguousField.setCalls).toBe(0);

    const ambiguousButton = createFixture({ duplicateSave: true });
    const buttonEnv = loadProgram();
    const buttonResult = await buttonEnv.run(createFakeCua(ambiguousButton), {
      op: 'apply',
      app: 'fixture.exe',
      submit: '保存',
    });
    expect(buttonResult.status).toBe('button-ambiguous');
    expect(ambiguousButton.invokeCalls).toBe(0);
    expect(ambiguousButton.submitted).toBe(false);
  });

  it('拒绝疑似密码字段，未知操作与缺失应用会在连接前报错', async () => {
    const state = createFixture();
    const env = loadProgram();
    const cua = createFakeCua(state);
    const secret = await env.run(cua, {
      op: 'apply',
      app: 'fixture.exe',
      fields: [['密码', 'secret']],
    });
    expect(secret.status).toBe('error');
    expect(secret.summary).toContain('密码');
    expect(state.setCalls).toBe(0);

    const unknown = await env.run(cua, { op: 'ocr', app: 'fixture.exe' });
    expect(unknown.status).toBe('error');
    expect(unknown.summary).toContain('未知 op');

    const missing = await env.run(cua, { op: 'observe' });
    expect(missing.status).toBe('error');
    expect(missing.summary).toContain('app');
  });

  it('wait 轮询直到回执出现，超时返回 timeout 且不重放输入', async () => {
    const state = createFixture();
    const env = loadProgram();
    const cua = createFakeCua(state);
    const waiting = env.run(cua, {
      op: 'wait',
      app: 'fixture.exe',
      until: '已保存',
      timeoutMs: 1200,
    });
    setTimeout(() => {
      state.submitted = true;
    }, 80);
    const matched = await waiting;
    expect(matched.status).toBe('matched');
    expect(matched.receipts).toEqual(['已保存']);
    expect(state.setCalls).toBe(0);
    expect(state.invokeCalls).toBe(0);

    const timeout = await env.run(cua, {
      op: 'wait',
      app: 'fixture.exe',
      waitFor: { name: '不存在的按钮', state: 'present' },
      timeoutMs: 50,
    });
    expect(timeout.status).toBe('timeout');
    expect(timeout.summary).toContain('超时');
  });

  it('相同界面状态下重复提交同一按钮会被阻止，提供当前 frame 才放行', async () => {
    const state = createFixture({ saveChangesView: false });
    const env = loadProgram();
    const cua = createFakeCua(state);
    const first = await env.run(cua, {
      op: 'apply',
      app: 'fixture.exe',
      submit: '保存',
      timeoutMs: 50,
    });
    expect(first.status).toBe('submitted');
    expect(first.guard).toBeTruthy();
    expect(state.invokeCalls).toBe(1);

    const repeat = await env.run(cua, {
      op: 'apply',
      app: 'fixture.exe',
      submit: '保存',
      guard: first.guard,
      timeoutMs: 50,
    });
    expect(repeat.status).toBe('repeat-blocked');
    expect(state.invokeCalls).toBe(1);

    const explicit = await env.run(cua, {
      op: 'apply',
      app: 'fixture.exe',
      submit: '保存',
      guard: first.guard,
      frame: first.frame,
      timeoutMs: 50,
    });
    expect(explicit.status).toBe('submitted');
    expect(state.invokeCalls).toBe(2);
  });

  it('status 只读能力且对锁定桌面停止操作', async () => {
    const env = loadProgram();
    const caps = await env.run(createFakeCua(createFixture()), { op: 'status' });
    expect(caps.status).toBe('ok');
    expect(caps.platform).toBe('windows');
    expect(caps.sessionLocked).toBe(false);

    const lockedEnv = loadProgram();
    const locked = await lockedEnv.run(
      {
        async getCapabilities(): Promise<Record<string, unknown>> {
          return { platform: 'windows', sessionLocked: true, systemInput: true, keyboard: [], methods: [] };
        },
      },
      { op: 'observe', app: 'fixture.exe' },
    );
    expect(locked.status).toBe('locked');
    expect(locked.summary).toContain('锁定');
  });

  it('observe 的 maxChars 会截断长树并标记 outputTruncated', async () => {
    const state = createFixture({ extraButtons: 80 });
    const env = loadProgram();
    const result = await env.run(createFakeCua(state), {
      op: 'observe',
      app: 'fixture.exe',
      maxChars: 500,
    });
    expect(result.status).toBe('observed');
    expect(result.outputTruncated).toBe(true);
    expect(result.tree?.length ?? 0).toBeLessThanOrEqual(500);
  });
});
