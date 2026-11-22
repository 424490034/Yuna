/**
 * @jest-environment node
 */
// info Browser Relay v2 下拉选项 worker 测试：归一化、页面表达式与调试器执行

import { loadWorker } from './helpers/browserRelaySandbox';

describe('Browser Relay v2 下拉选项 worker', () => {
  it('归一化入参并计算多选计划', () => {
    const { sandbox } = loadWorker();
    expect(
      sandbox.YunaRelay.selectOptions.normalizeChoices(['北京', { label: '上海' }, { index: 1 }]),
    ).toEqual([
      { kind: 'string', value: '北京' },
      { kind: 'label', value: '上海' },
      { kind: 'index', value: 1 },
    ]);
    expect(() =>
      sandbox.YunaRelay.selectOptions.normalizeChoices([{ label: 'a', value: 'b' }]),
    ).toThrow(/select\(\)/);
    const plan = sandbox.YunaRelay.selectOptions.planChoices(
      sandbox.YunaRelay.selectOptions.normalizeChoices(['same', 'other', 'same']),
      [
        { index: 0, label: '甲', value: 'same', disabled: false },
        { index: 1, label: '乙', value: 'same', disabled: false },
        { index: 2, label: '丙', value: 'other', disabled: false },
      ],
      true,
    );
    expect(plan).toEqual({ indices: [0, 2], missing: [] });
  });

  it('页面表达式完成单选并派发输入事件', () => {
    const { sandbox } = loadWorker();
    const events: string[] = [];
    let selectedIndex = -1;
    const options = [
      { label: '北京', text: '北京', value: 'beijing', disabled: false, selected: false },
      { label: '上海', text: '上海', value: 'shanghai', disabled: false, selected: false },
    ];
    const select = {
      tagName: 'SELECT',
      multiple: false,
      options,
      get selectedIndex(): number {
        return selectedIndex;
      },
      set selectedIndex(value: number) {
        selectedIndex = value;
        options.forEach((option, index) => {
          option.selected = index === value;
        });
      },
      dispatchEvent(event: { type: string }): boolean {
        events.push(event.type);
        return true;
      },
    };
    /** 页面事件替身 */
    class FakeEvent {
      readonly type: string;
      constructor(type: string) {
        this.type = type;
      }
    }
    const evaluate = (choices: string[]): unknown => {
      const expression = sandbox.YunaRelay.selectOptions.buildExpression(
        '#city',
        sandbox.YunaRelay.selectOptions.normalizeChoices(choices),
      );
      const runner = new Function(
        'document',
        'Event',
        `return ${expression}`,
      ) as (document: unknown, event: unknown) => unknown;
      return runner(
        { querySelector: (selector: string) => (selector === '#city' ? select : null) },
        FakeEvent,
      );
    };
    expect(evaluate(['上海', 'missing'])).toEqual({ missing: ['"missing"'] });
    expect(evaluate(['上海'])).toEqual({ selected: ['shanghai'] });
    expect(selectedIndex).toBe(1);
    expect(events).toEqual(['input', 'change']);
  });

  it('执行读取调试器返回并抛出未命中', async () => {
    const { sandbox } = loadWorker();
    const chromeApi = {
      debugger: {
        sendCommand: async () => ({ result: { value: { selected: ['shanghai'] } } }),
      },
    };
    await expect(
      sandbox.YunaRelay.selectOptions.run(chromeApi, {
        tabId: 3,
        selector: '#city',
        choices: ['上海'],
      }),
    ).resolves.toEqual(['shanghai']);
    const missingApi = {
      debugger: { sendCommand: async () => ({ result: { value: { missing: ['"无"'] } } }) },
    };
    await expect(
      sandbox.YunaRelay.selectOptions.run(missingApi, {
        tabId: 3,
        selector: '#city',
        choices: ['无'],
      }),
    ).rejects.toThrow(/没有匹配/);
  });
});
