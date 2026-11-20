/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 检查器接口 */
interface InspectorShape {
  /** 构建检查器 */
  build: (task: Record<string, unknown>) => HTMLElement;
}

/**
 * 加载检查器依赖脚本
 * @returns 检查器接口
 */
const loadInspector = (): InspectorShape => {
  requireWeb('../web/ui.js');
  requireWeb('../web/task-inspector-panels.js');
  requireWeb('../web/task-inspector.js');
  return (window as unknown as { YunaTaskInspector: InspectorShape })
    .YunaTaskInspector;
};

/** 示例任务，覆盖选项与地址两个面板 */
const createTask = (): Record<string, unknown> => ({
  gid: '0123456789abcdef',
  options: { split: '5' },
  uris: [{ uri: 'https://example.com/a.zip', status: 'used' }],
});

describe('web 任务检查器标签页无障碍', () => {
  /**
   * 构建检查器根元素
   * @returns 检查器元素
   */
  const buildInspector = (): HTMLElement => {
    const inspector = loadInspector();
    const root = inspector.build(createTask());
    document.body.appendChild(root);
    return root;
  };

  it('标签列表与面板建立 aria 关系且仅活动标签可聚焦', () => {
    const root = buildInspector();
    const tablist = root.querySelector('[role="tablist"]');
    expect(tablist?.getAttribute('aria-orientation')).toBe('horizontal');
    expect(tablist?.getAttribute('aria-label')).toBe('任务检查器');

    const tabs = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    expect(tabs.length).toBeGreaterThan(1);

    const panel = root.querySelector('[role="tabpanel"]');
    expect(panel).not.toBeNull();
    expect(panel?.id).not.toBe('');

    tabs.forEach((tab, index) => {
      expect(tab.id).not.toBe('');
      expect(tab.getAttribute('aria-controls')).toBe(panel?.id);
      expect(tab.getAttribute('tabindex')).toBe(index === 0 ? '0' : '-1');
    });
    const active = tabs.filter(
      (tab) => tab.getAttribute('aria-selected') === 'true',
    );
    expect(active).toHaveLength(1);
    expect(active[0]).toBe(tabs[0]);
    expect(panel?.getAttribute('aria-labelledby')).toBe(tabs[0].id);
  });

  it('方向键、Home 与 End 切换标签并同步面板名称', () => {
    const root = buildInspector();
    const tabs = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const panel = root.querySelector('[role="tabpanel"]');
    const first = tabs[0];
    const second = tabs[1];
    const last = tabs[tabs.length - 1];

    first.focus();
    first.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(document.activeElement).toBe(second);
    expect(second.getAttribute('aria-selected')).toBe('true');
    expect(second.getAttribute('tabindex')).toBe('0');
    expect(first.getAttribute('tabindex')).toBe('-1');
    expect(panel?.getAttribute('aria-labelledby')).toBe(second.id);

    second.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    expect(document.activeElement).toBe(last);
    expect(last.getAttribute('aria-selected')).toBe('true');

    last.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    expect(document.activeElement).toBe(first);
    expect(first.getAttribute('aria-selected')).toBe('true');

    first.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
    );
    expect(document.activeElement).toBe(last);
    expect(last.getAttribute('aria-selected')).toBe('true');
  });

  it('检查器表格表头声明列作用域', () => {
    const root = buildInspector();
    const headers = Array.from(
      root.querySelectorAll<HTMLTableCellElement>('.inspector__table th'),
    );
    expect(headers.length).toBeGreaterThan(0);
    headers.forEach((header) => {
      expect(header.getAttribute('scope')).toBe('col');
    });
  });
});
