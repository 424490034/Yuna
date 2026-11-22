/**
 * @jest-environment node
 */
// info 侧边栏逻辑测试：模型选择、输入拼装、对话记录投影与会话状态

import { createExtensionSandbox } from './helpers/extensionSandbox';

interface Model {
  id: string;
  provider: string;
  name: string;
  key: string;
  contextWindow: number | null;
}
interface ModelPickerModule {
  normalizeModels(list: unknown): Model[];
  filterModels(models: Model[], query: string): Model[];
  groupModels(models: Model[]): { provider: string; models: Model[] }[];
  resolveSelected(models: Model[], key: string): Model | null;
}
interface TabTag {
  target: string;
  url: string;
  title: string;
  viewport: string;
}
interface ComposerModule {
  TAB_AUTHORIZATION: string;
  tabContextTag(tab: {
    target: string;
    url: string;
    title: string;
    viewport: { width: number; height: number } | null;
  }): string;
  composePrompt(tags: string[], text: string): string;
  parsePrompt(prompt: string): { tabs: TabTag[]; text: string };
  parseComposerInput(text: string):
    | { kind: 'empty'; text: string }
    | { kind: 'prompt'; text: string }
    | { kind: 'command'; name: string; args: string; text: string };
  classifySubmit(text: string, working: boolean): 'empty' | 'send' | 'steer';
}
interface StepRow {
  kind: 'step';
  id: string;
  label: string;
  status: string;
}
interface TranscriptItem {
  kind: string;
  id: string;
  text?: string;
  stepCount?: number;
  rows?: StepRow[];
}
interface TranscriptModule {
  describeTool(name: string, args: Record<string, unknown>): string;
  buildTranscript(entries: unknown[]): TranscriptItem[];
  summarizeTranscript(entries: unknown[]): { messages: number; tools: number; errors: number };
}
interface SessionSnapshot {
  sessions: { id: string; title: string; messageCount: number }[];
  activeId: string;
  active: { id: string; title: string; messages: { role: string; text: string }[] } | null;
  models: Model[];
  modelKey: string;
  draft: string;
  status: string;
}
interface PanelStore {
  newSession(title?: string): { id: string };
  selectSession(id: string): boolean;
  removeSession(id: string): boolean;
  appendMessage(message: Record<string, unknown>): unknown;
  setDraft(text: string): void;
  setModels(models: Model[], modelKey: string): void;
  selectModel(key: string): void;
  setStatus(status: string): void;
  ingestEvent(event: Record<string, unknown>): unknown;
  getSnapshot(): SessionSnapshot;
  serialize(): string;
  hydrate(raw: string): boolean;
}
interface SessionModule {
  createPanelStore(options?: { now?: () => number; seed?: number }): PanelStore;
}

function loadPanel(): {
  picker: ModelPickerModule;
  composer: ComposerModule;
  transcript: TranscriptModule;
  session: SessionModule;
} {
  const sandbox = createExtensionSandbox();
  sandbox.run('panel/model-picker.js');
  sandbox.run('panel/composer.js');
  sandbox.run('panel/transcript.js');
  sandbox.run('panel/session-core.js');
  sandbox.run('panel/session.js');
  const relay = sandbox.relay();
  const panel = relay.panel as Record<string, ModelPickerModule & ComposerModule & TranscriptModule & SessionModule>;
  return {
    picker: panel.modelPicker as ModelPickerModule,
    composer: panel.composer as ComposerModule,
    transcript: panel.transcript as TranscriptModule,
    session: panel.session as SessionModule,
  };
}

describe('侧边栏模型选择器', () => {
  const picker = loadPanel().picker;

  it('归一化并去重模型，保留上下文窗口', () => {
    const models = picker.normalizeModels([
      { id: 'm1', provider: 'acme', name: 'One', contextWindow: 200000 },
      { id: 'm1', provider: 'acme' },
      { id: '', provider: 'acme' },
      { id: 'm2', provider: 'beta' },
    ]);
    expect(models).toEqual([
      { id: 'm1', provider: 'acme', name: 'One', key: 'acme/m1', contextWindow: 200000 },
      { id: 'm2', provider: 'beta', name: 'm2', key: 'beta/m2', contextWindow: null },
    ]);
  });

  it('按名称、标识与提供方过滤并分组', () => {
    const models = picker.normalizeModels([
      { id: 'alpha', provider: 'acme', name: 'Alpha' },
      { id: 'beta', provider: 'acme', name: 'Beta' },
      { id: 'gamma', provider: 'other', name: 'Gamma' },
    ]);
    expect(picker.filterModels(models, 'bet').map((model) => model.id)).toEqual(['beta']);
    expect(picker.filterModels(models, 'acme').map((model) => model.id)).toEqual(['alpha', 'beta']);
    expect(picker.groupModels(models).map((group) => group.provider)).toEqual(['acme', 'other']);
    expect(picker.resolveSelected(models, 'other/gamma')?.id).toBe('gamma');
    expect(picker.resolveSelected(models, 'missing/model')?.id).toBe('alpha');
  });
});

describe('侧边栏输入框', () => {
  const composer = loadPanel().composer;

  it('拼装标签上下文并可回读', () => {
    const tag = composer.tabContextTag({
      target: 'PAGEab12.7',
      url: 'https://example.com/a?b=1&c=2',
      title: '示例 "标题"',
      viewport: { width: 1440.4, height: 900.6 },
    });
    expect(tag).toBe(
      '<chrome-tab target="PAGEab12.7" url="https://example.com/a?b=1&amp;c=2" title="示例 &quot;标题&quot;" viewport="1440x901"/>',
    );
    const prompt = composer.composePrompt([tag], '比较这两个页面');
    expect(prompt).toContain(composer.TAB_AUTHORIZATION);
    expect(composer.parsePrompt(prompt)).toEqual({
      tabs: [
        {
          target: 'PAGEab12.7',
          url: 'https://example.com/a?b=1&c=2',
          title: '示例 "标题"',
          viewport: '1440x901',
        },
      ],
      text: '比较这两个页面',
    });
  });

  it('无标签时保持原始文本', () => {
    expect(composer.composePrompt([], '直接提问')).toBe('直接提问');
    expect(composer.parsePrompt('直接提问')).toEqual({ tabs: [], text: '直接提问' });
  });

  it('解析斜杠命令与发送方式', () => {
    expect(composer.parseComposerInput('  /tabs  hello ')).toEqual({
      kind: 'command',
      name: 'tabs',
      args: 'hello',
      text: '  /tabs  hello ',
    });
    expect(composer.parseComposerInput('普通提示')).toEqual({ kind: 'prompt', text: '普通提示' });
    expect(composer.parseComposerInput('   ')).toEqual({ kind: 'empty', text: '' });
    expect(composer.classifySubmit(' ', false)).toBe('empty');
    expect(composer.classifySubmit('继续', false)).toBe('send');
    expect(composer.classifySubmit('继续', true)).toBe('steer');
  });
});

describe('侧边栏对话记录', () => {
  const transcript = loadPanel().transcript;

  it('把连续工具调用折叠成一组步骤', () => {
    const items = transcript.buildTranscript([
      { id: 'u1', role: 'user', text: '打开页面' },
      { id: 't1', role: 'tool', name: 'browser', text: '', args: { url: 'https://a.test' } },
      { id: 't2', role: 'tool', name: 'bash', text: '', args: { command: 'pnpm test\necho done' } },
      { id: 'a1', role: 'assistant', text: '完成' },
    ]);
    expect(items.map((item) => item.kind)).toEqual(['user', 'steps', 'reply']);
    const group = items[1];
    expect(group.stepCount).toBe(2);
    expect(group.rows?.map((row) => row.label)).toEqual(['浏览器操作 https://a.test', '运行 pnpm test']);
  });

  it('统计消息、工具与错误数量', () => {
    expect(
      transcript.summarizeTranscript([
        { role: 'user', text: 'hi' },
        { role: 'tool', name: 'read', status: 'error' },
      ]),
    ).toEqual({ messages: 1, tools: 1, errors: 1 });
  });
});

describe('侧边栏会话状态', () => {
  it('新建会话、追加消息并自动生成标题', () => {
    let clock = 100;
    const store = loadPanel().session.createPanelStore({ now: () => clock++, seed: 0 });
    const first = store.getSnapshot();
    expect(first.sessions).toHaveLength(1);
    store.appendMessage({ role: 'user', text: '  整理当前页面的表格  ' });
    const snapshot = store.getSnapshot();
    expect(snapshot.active?.title).toBe('整理当前页面的表格');
    expect(snapshot.active?.messages[0]).toMatchObject({ role: 'user', text: '  整理当前页面的表格  ' });
    const second = store.newSession('第二会话');
    expect(store.getSnapshot().activeId).toBe(second.id);
    expect(store.selectSession(first.activeId)).toBe(true);
    expect(store.getSnapshot().activeId).toBe(first.activeId);
  });

  it('模型选择、状态事件与序列化恢复', () => {
    const store = loadPanel().session.createPanelStore({ seed: 10 });
    const models = loadPanel().picker.normalizeModels([
      { id: 'm1', provider: 'acme', name: 'One' },
      { id: 'm2', provider: 'acme', name: 'Two' },
    ]);
    store.setModels(models, 'acme/m2');
    expect(store.getSnapshot().modelKey).toBe('acme/m2');
    store.setStatus('connected');
    store.ingestEvent({ event: 'scheduledRun', shortcutId: 'sc-1' });
    expect(store.getSnapshot().active?.messages.at(-1)?.text).toContain('sc-1');
    const serialized = store.serialize();
    const restored = loadPanel().session.createPanelStore({ seed: 20 });
    expect(restored.hydrate(serialized)).toBe(true);
    expect(restored.getSnapshot().active?.messages.at(-1)?.text).toContain('sc-1');
    expect(restored.hydrate('{broken')).toBe(false);
  });
});
