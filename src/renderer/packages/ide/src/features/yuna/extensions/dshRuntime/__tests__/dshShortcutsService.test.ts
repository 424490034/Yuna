/**
 * @jest-environment jsdom
 */
/**
 * dshShortcutsService 用例：命令注册、键帽目录、冲突校验与键盘派发。
 */
import { createDshShortcutsService } from '../dshShortcutsService';
import type { DshShortcutsService } from '../dshShortcutContracts';

/** 桌面 Windows 平台绑定样例 */
const CHAT_BINDING = { code: 'KeyP', modifiers: ['primary', 'shift'] as const };

/** 构造测试命令 */
function makeCommand(id: string, run: () => void, overrides: Partial<{
  regions: readonly ('page' | 'editable' | 'terminal')[];
  binding: typeof CHAT_BINDING;
}> = {}) {
  /** 绑定声明 */
  const binding = overrides.binding ?? CHAT_BINDING;
  return {
    id,
    label: () => `label:${id}`,
    aliases: [],
    defaults: {
      'desktop:windows': binding,
      'desktop:macos': binding,
      'desktop:linux': binding,
      'web:windows': binding,
      'web:macos': binding,
    },
    regions: overrides.regions ?? ['page', 'editable'],
    modals: [],
    resolve: () => ({ status: 'handled' as const, run }),
  };
}

/** 当前用例服务实例 */
let service: DshShortcutsService;

beforeEach(() => {
  service = createDshShortcutsService({ runtime: 'desktop', platform: 'windows' });
});

afterEach(() => {
  service.dispose();
});

describe('dshShortcutsService', () => {
  it('注册命令后目录快照立即更新并在微任务中合并通知订阅方', async () => {
    /** 订阅触发次数 */
    let notified = 0;
    const unsubscribe = service.catalog.subscribe(() => {
      notified += 1;
    });
    const dispose = service.register(makeCommand('pet-chat.open', () => undefined));
    expect(notified).toBe(0);
    const rows = service.catalog.getSnapshot();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'pet-chat.open',
      label: 'label:pet-chat.open',
      keys: ['Ctrl', '+', 'Shift', '+', 'P'],
      aria: 'Control+Shift+P',
      conflicts: [],
    });
    await Promise.resolve();
    expect(notified).toBe(1);
    dispose();
    expect(service.catalog.getSnapshot()).toHaveLength(0);
    unsubscribe();
  });

  it('同一轮批量注册只广播一次，微任务前键盘派发即可命中最新索引', async () => {
    /** 订阅触发次数 */
    let notified = 0;
    service.catalog.subscribe(() => {
      notified += 1;
    });
    /** 命中次数 */
    let runs = 0;
    service.register(makeCommand('batch.k', () => {
      runs += 1;
    }, { binding: { code: 'KeyK', modifiers: ['primary', 'shift'] } }));
    service.register(makeCommand('batch.l', () => undefined, {
      binding: { code: 'KeyL', modifiers: ['primary', 'shift'] },
    }));
    expect(notified).toBe(0);
    const event = new KeyboardEvent('keydown', {
      code: 'KeyK',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(runs).toBe(1);
    expect(event.defaultPrevented).toBe(true);
    await Promise.resolve();
    expect(notified).toBe(1);
  });

  it('重复命令 id 与默认键位冲突均抛错', () => {
    service.register(makeCommand('pet-chat.open', () => undefined));
    expect(() => service.register(makeCommand('pet-chat.open', () => undefined))).toThrow(
      'Duplicate shortcut command id',
    );
    expect(() => service.register(makeCommand('pet-chat.other', () => undefined))).toThrow(
      'Shortcut conflict',
    );
  });

  it('键盘事件命中命令时阻止默认行为并执行动作', () => {
    /** 动作执行次数 */
    let runs = 0;
    service.register(makeCommand('pet-chat.open', () => {
      runs += 1;
    }));
    /** 一次 Ctrl+Shift+P 键盘事件 */
    const event = new KeyboardEvent('keydown', {
      code: 'KeyP',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(runs).toBe(1);
    expect(event.defaultPrevented).toBe(true);
    /** 缺少 Shift 的事件不触发 */
    const plainEvent = new KeyboardEvent('keydown', {
      code: 'KeyP',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(plainEvent);
    expect(runs).toBe(1);
    expect(plainEvent.defaultPrevented).toBe(false);
  });

  it('按输入区域过滤命令：仅 page 区域命令在输入框内不触发', () => {
    /** page 限定动作执行次数 */
    let pageRuns = 0;
    service.register(makeCommand('page-only', () => {
      pageRuns += 1;
    }, { regions: ['page'] }));
    /** 输入框目标元素 */
    const input = document.createElement('input');
    document.body.appendChild(input);
    /** 派发到输入框的键盘事件 */
    const event = new KeyboardEvent('keydown', {
      code: 'KeyP',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(event);
    expect(pageRuns).toBe(0);
    input.remove();
  });

  it('固定命令观察者消费输入时阻止默认行为', () => {
    /** 观察者收到的次数 */
    let observed = 0;
    service.registerFixed({
      id: 'fixed.action',
      label: () => '固定动作',
      keys: ['Ctrl', 'K'],
      bindings: [{ code: 'KeyK', modifiers: ['primary'] }],
      group: 'application',
    });
    expect(service.fixedCatalog.getSnapshot()[0]?.keys).toEqual(['Ctrl', 'K']);
    service.observeFixedInput((input) => {
      if (input.type === 'keydown') {
        observed += 1;
        input.consume();
      }
    });
    /** 派发一次 Ctrl+K */
    const event = new KeyboardEvent('keydown', {
      code: 'KeyK',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(observed).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('配置编辑校验版本并更新目录绑定', async () => {
    service.register(makeCommand('pet-chat.open', () => undefined));
    const initial = service.config.getSnapshot();
    expect(initial.usingDefaults).toBe(true);
    const stale = await service.edit(
      { type: 'set', id: 'pet-chat.open', binding: { code: 'KeyL', modifiers: ['primary', 'shift'] } },
      'stale-revision',
    );
    expect(stale.status).toBe('stale');
    const saved = await service.edit(
      { type: 'set', id: 'pet-chat.open', binding: { code: 'KeyL', modifiers: ['primary', 'shift'] } },
      initial.revision,
    );
    expect(saved.status).toBe('saved');
    expect(service.config.getSnapshot().usingDefaults).toBe(false);
    expect(service.catalog.getSnapshot()[0]?.keys).toEqual(['Ctrl', '+', 'Shift', '+', 'L']);
  });

  it('配置修改后立即更新派发索引，旧键失效且新键生效', async () => {
    let runs = 0;
    service.register(makeCommand('pet-chat.open', () => {
      runs += 1;
    }));
    const initial = service.config.getSnapshot();
    await service.edit(
      { type: 'set', id: 'pet-chat.open', binding: { code: 'KeyL', modifiers: ['primary', 'shift'] } },
      initial.revision,
    );
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyP', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
    }));
    expect(runs).toBe(0);
    const newEvent = new KeyboardEvent('keydown', {
      code: 'KeyL', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
    });
    window.dispatchEvent(newEvent);
    expect(runs).toBe(1);
    expect(newEvent.defaultPrevented).toBe(true);
  });
});
