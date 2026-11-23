/**
 * @jest-environment jsdom
 */
// info 教学录制逻辑测试：元素识别、选择器稳定性、步骤清洗与教程生成

import { createExtensionSandbox } from './helpers/extensionSandbox';

interface TeachElement {
  getAttribute(name: string): string | null;
  readonly localName: string;
  readonly id: string;
  readonly parentElement: TeachElement | null;
}
interface TeachRoot {
  getElementById(id: string): TeachElement | null;
  querySelectorAll(selector: string): ArrayLike<TeachElement>;
}
interface ElementModule {
  roleFor(element: TeachElement): string | undefined;
  nameFor(
    element: TeachElement,
    root: TeachRoot,
    text: (element: TeachElement, includeHidden: boolean) => string,
  ): string | undefined;
  selectorFor(element: TeachElement, root: TeachRoot, escape: (value: string) => string): string | undefined;
}
interface TeachStep {
  kind: string;
  url: string;
  title: string;
  at: number;
  value?: string;
  name?: string;
  selector?: string;
  narration?: string;
}
interface Recorder {
  start(): void;
  stop(): void;
  isRecording(): boolean;
  add(raw: Record<string, unknown>): TeachStep | null;
  remove(at: number): void;
  narrate(text: string): void;
  take(): TeachStep[];
  clear(): void;
}
interface RecorderModule {
  sanitizeStep(raw: Record<string, unknown>, now: number): TeachStep | null;
  createTeachRecorder(options?: { now?: () => number }): Recorder;
}
interface TutorialModule {
  hostOf(url: string): string;
  describeStep(step: TeachStep): string;
  generateTutorial(steps: TeachStep[], options?: Record<string, unknown>): string;
  buildShortcutPrompt(steps: TeachStep[]): string;
}

function loadTeach(): {
  element: ElementModule;
  recorder: RecorderModule;
  tutorial: TutorialModule;
} {
  const sandbox = createExtensionSandbox({ document: global.document });
  sandbox.run('teach/element.js');
  sandbox.run('teach/recorder.js');
  sandbox.run('teach/tutorial.js');
  const relay = sandbox.relay();
  const teach = relay.teach as Record<string, unknown>;
  return {
    element: teach.element as ElementModule,
    recorder: teach.recorder as RecorderModule,
    tutorial: teach.tutorial as TutorialModule,
  };
}

describe('教学元素识别', () => {
  const { element } = loadTeach();

  it('使用稳定祖先并区分重复控件', () => {
    document.body.innerHTML = `
      <main id="cart:panel"><button id="duplicate">Remove</button><button id="duplicate">Checkout</button></main>
      <aside><button>Other</button><button>Ignore</button></aside>`;
    const target = document.querySelectorAll('main > button')[1] as unknown as TeachElement;
    const selector = element.selectorFor(target, document as unknown as TeachRoot, (value) =>
      value.replaceAll(':', '\\:'),
    );
    expect(selector).toBe('#cart\\:panel > button:nth-child(2)');
    expect(document.querySelectorAll(selector ?? '').length).toBe(1);
  });

  it('优先唯一测试属性而非易变结构', () => {
    document.body.innerHTML = '<button>Cancel</button><button data-testid="checkout">Continue</button>';
    const target = document.querySelectorAll('button')[1] as unknown as TeachElement;
    expect(element.selectorFor(target, document as unknown as TeachRoot, (value) => value)).toBe(
      'button[data-testid="checkout"]',
    );
  });

  it('解析 ARIA 名称与角色，密码框不命名', () => {
    document.body.innerHTML = `
      <span id="region" hidden> Billing </span><span id="leaf" aria-label="History">Ignored</span>
      <button aria-labelledby="region missing leaf" aria-label="Fallback">Visible button</button>
      <select multiple><option>First</option><option>Second</option></select>
      <input type="password" value="must-not-record">
      <a href="/back"> Back    to cart </a>`;
    const [button, select, password, link] = Array.from(
      document.querySelectorAll('button, select, input, a'),
    ) as unknown as TeachElement[];
    const describe = (target: TeachElement): string | undefined =>
      element.nameFor(target, document as unknown as TeachRoot, (item, includeHidden) => {
        if (!includeHidden && item.getAttribute('hidden') !== null) {
          return '';
        }
        return (item as unknown as { textContent: string | null }).textContent ?? '';
      });
    expect([element.roleFor(button), describe(button)]).toEqual(['button', 'Billing History']);
    expect(element.roleFor(select)).toBe('listbox');
    expect([element.roleFor(password), describe(password)]).toEqual([undefined, undefined]);
    expect([element.roleFor(link), describe(link)]).toEqual(['link', 'Back to cart']);
  });
});

describe('教学步骤仓库', () => {
  it('未开始时忽略步骤，开始后清洗文本与敏感值', () => {
    let clock = 1000;
    const recorder = loadTeach().recorder.createTeachRecorder({ now: () => clock++ });
    expect(recorder.add({ kind: 'click' })).toBeNull();
    recorder.start();
    expect(recorder.isRecording()).toBe(true);
    const step = recorder.add({
      kind: 'type',
      url: 'https://example.com',
      title: 'Demo',
      name: '  搜索  框  ',
      value: 'secret',
      sensitive: true,
      text: 'x'.repeat(200),
      viewport: { width: 800, height: 600 },
    });
    expect(step).toMatchObject({ kind: 'type', name: '搜索 框', at: 1000 });
    expect(step?.value).toBeUndefined();
    expect(step?.selector).toBeUndefined();
    expect((step as unknown as { text: string }).text).toHaveLength(120);
    recorder.stop();
    expect(recorder.add({ kind: 'click' })).toBeNull();
  });

  it('旁白合并到最后一步，移除按时间生效', () => {
    let clock = 10;
    const recorder = loadTeach().recorder.createTeachRecorder({ now: () => clock++ });
    recorder.start();
    recorder.add({ kind: 'click', url: '', title: '' });
    recorder.add({ kind: 'click', url: '', title: '' });
    recorder.narrate('先打开菜单');
    expect(recorder.take()[1].narration).toBe('先打开菜单');
    recorder.narrate('再点保存');
    expect(recorder.take()[1].narration).toBe('先打开菜单 再点保存');
    recorder.remove(recorder.take()[0].at);
    expect(recorder.take()).toHaveLength(1);
  });

  it('清洗非法步骤并保留坐标', () => {
    const sanitize = loadTeach().recorder.sanitizeStep;
    expect(sanitize({ kind: 'unknown' }, 1)).toBeNull();
    expect(
      sanitize({ kind: 'click', url: 'https://a.test', title: 'A', x: 12.6, y: 8.2, viewport: { width: 1, height: 2 } }, 5),
    ).toMatchObject({ kind: 'click', x: 13, y: 8, at: 5 });
  });
});

describe('教学教程生成', () => {
  const { tutorial } = loadTeach();
  const steps: TeachStep[] = [
    {
      kind: 'click',
      url: 'https://shop.example.com/cart',
      title: '购物车',
      at: 1,
      name: '结算',
      selector: 'button#checkout',
    },
    {
      kind: 'type',
      url: 'https://shop.example.com/cart',
      title: '购物车',
      at: 2,
      name: '优惠码',
      value: 'SAVE10',
    },
    {
      kind: 'key',
      url: 'https://shop.example.com/cart',
      title: '购物车',
      at: 3,
      narration: '提交订单',
    },
  ];

  it('生成带编号、选择器与旁白的 Markdown', () => {
    const text = tutorial.generateTutorial(steps, { title: '下单教程' });
    expect(text).toContain('# 下单教程');
    expect(text).toContain('1. 点击「结算」（shop.example.com）');
    expect(text).toContain('选择器：`button#checkout`');
    expect(text).toContain('2. 在「优惠码」输入「SAVE10」');
    expect(text).toContain('说明：提交订单');
    expect(tutorial.generateTutorial([])).toContain('暂无录制步骤');
  });

  it('生成可复用快捷指令提示词并提取主机名', () => {
    expect(tutorial.hostOf('https://a.example.com/x?y=1')).toBe('a.example.com');
    expect(tutorial.hostOf('not-a-url')).toBe('not-a-url');
    const prompt = tutorial.buildShortcutPrompt(steps);
    expect(prompt).toContain('可复用的快捷指令提示词');
    expect(prompt).toContain('选择器：`button#checkout`');
  });
});
