/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 检查器选项 */
interface InspectorOptions {
  /** 任务 GID */
  gid: string;
  /** 是否为 NAS 模式 */
  nas: boolean;
}

/** 检查器接口 */
interface InspectorShape {
  /** 构建检查器 */
  build: (task: Record<string, unknown>, options?: InspectorOptions) => HTMLElement;
}

/** 示例任务 */
const createTask = (): Record<string, unknown> => ({
  gid: '0123456789abcdef',
  options: { split: '5' },
  uris: [{ uri: 'https://example.com/a.zip', status: 'used' }],
  files: [
    {
      index: 1,
      path: '/downloads/note.txt',
      length: 5,
      completedLength: 5,
      selected: true,
      uris: [],
    },
  ],
});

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

/**
 * 读取指定标签页按钮
 * @param root 根元素
 * @param label 标签文本
 * @returns 标签按钮
 */
const findTab = (root: HTMLElement, label: string): HTMLButtonElement => {
  const buttons = Array.from(
    root.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  );
  const target = buttons.find((button) => button.textContent === label);
  if (!target) {
    throw new Error(`未找到标签：${label}`);
  }
  return target;
};

describe('web 任务检查器文件操作', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    document.body.textContent = '';
  });

  it('NAS 模式展示文件标签并提供打开与下载操作', () => {
    const inspector = loadInspector();
    const root = inspector.build(createTask(), {
      gid: '0123456789abcdef',
      nas: true,
    });
    document.body.appendChild(root);
    const filesTab = findTab(root, '文件');
    filesTab.click();
    const buttons = Array.from(
      root.querySelectorAll<HTMLButtonElement>('.file-select__actions button'),
    );
    expect(buttons.map((button) => button.textContent)).toEqual([
      '打开',
      '下载',
    ]);
    const openSpy = jest
      .spyOn(window, 'open')
      .mockImplementation(() => null);
    buttons[0].click();
    expect(openSpy).toHaveBeenCalledWith(
      '/api/nas/tasks/0123456789abcdef/files/1/content?disposition=inline',
      '_blank',
      'noopener',
    );
    let href = '';
    jest
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        href = this.href;
      });
    buttons[1].click();
    expect(href).toContain(
      '/api/nas/tasks/0123456789abcdef/files/1/content?disposition=attachment',
    );
  });

  it('非 NAS 模式不展示文件操作标签', () => {
    const inspector = loadInspector();
    const root = inspector.build(createTask(), {
      gid: '0123456789abcdef',
      nas: false,
    });
    document.body.appendChild(root);
    expect(
      root.querySelectorAll('[role="tab"]').length > 0,
    ).toBe(true);
    const labels = Array.from(
      root.querySelectorAll('[role="tab"]'),
    ).map((tab) => tab.textContent);
    expect(labels).not.toContain('文件');
  });
});
