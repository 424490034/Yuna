/**
 * @jest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { TaskDto } from '../core/types';

/** Web 静态目录 */
const webDir = path.join(__dirname, '..', 'web');
/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/**
 * 读取 Web 静态文件
 * @param name 文件名
 * @returns 文件内容
 */
const readWebFile = (name: string): string =>
  fs.readFileSync(path.join(webDir, name), 'utf8');

/**
 * 载入页面主体结构
 */
const loadBody = (): void => {
  const html = readWebFile('index.html');
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  document.body.innerHTML = bodyMatch ? bodyMatch[1] : '';
};

/** Web UI 动态构建接口 */
interface WebUiShape {
  /** 构建任务行 */
  buildTaskRow: (task: TaskDto, selected: boolean) => HTMLTableRowElement;
  /** 渲染任务列表 */
  renderTasks: (
    elements: { tbody: HTMLElement; empty: HTMLElement; table: HTMLElement },
    tasks: TaskDto[],
    selected?: Set<string>,
  ) => void;
}

/**
 * 加载 Web UI 脚本并读取导出
 * @returns Web UI 接口
 */
const loadUi = (): WebUiShape => {
  requireWeb('../web/ui.js');
  return (window as unknown as { YunaUi: WebUiShape }).YunaUi;
};

/** 示例任务 */
const createTask = (): TaskDto => ({
  gid: '0123456789abcdef',
  status: 'active',
  name: 'demo.zip',
  dir: '/downloads',
  totalLength: 2048,
  completedLength: 1024,
  downloadSpeed: 512,
  uploadSpeed: 0,
  progress: 50,
  connections: 2,
  isBt: false,
  metadataReady: true,
  errorCode: '',
  errorMessage: '',
  files: [],
});

describe('web ui 响应式样式', () => {
  /** 合并后的样式文本 */
  const css = [
    readWebFile('base.css'),
    readWebFile('components.css'),
    readWebFile('features.css'),
  ].join('\n');

  it('声明 720px 与 480px 窄屏断点', () => {
    expect(css).toContain('@media (max-width: 720px)');
    expect(css).toContain('@media (max-width: 480px)');
  });

  it('窄屏按钮与表单控件满足触摸目标', () => {
    const components = readWebFile('components.css');
    expect(components).toMatch(
      /@media \(max-width: 720px\)[\s\S]*?min-height: var\(--control-height\)/,
    );
    expect(components).toMatch(
      /@media \(max-width: 720px\)[\s\S]*?min-height: var\(--control-height-lg\)/,
    );
  });

  it('窄屏工具栏、批量栏、分页与弹窗具备响应式规则', () => {
    const features = readWebFile('features.css');
    expect(features).toMatch(/@media \(max-width: 480px\)[\s\S]*?\.tabs/);
    expect(features).toMatch(/@media \(max-width: 480px\)[\s\S]*?\.toolbar/);
    expect(features).toMatch(/@media \(max-width: 480px\)[\s\S]*?\.batch-bar/);
    expect(features).toMatch(
      /@media \(max-width: 480px\)[\s\S]*?\.tasks-pagination/,
    );
    expect(features).toMatch(
      /@media \(max-width: 480px\)[\s\S]*?\.modal__actions/,
    );
  });

  it('表格采用横向滚动方案而非破坏列结构', () => {
    const components = readWebFile('components.css');
    expect(components).toContain('.table-wrap');
    expect(components).toContain('overflow-x: auto');
    expect(components).toMatch(/\.tasks \{[\s\S]*?min-width:/);
  });

  it('焦点可见样式使用主题变量且高对比模式可覆盖', () => {
    const base = readWebFile('base.css');
    expect(base).toContain(':focus-visible');
    expect(base).toContain('outline: 2px solid var(--focus-ring)');
    expect(base).toMatch(
      /@media \(prefers-contrast: more\)[\s\S]*?--focus-ring/,
    );
  });

  it('明暗主题跟随系统并支持手动覆盖', () => {
    const base = readWebFile('base.css');
    expect(base).toContain('color-scheme: dark');
    expect(base).toContain(":root[data-theme='light']");
    expect(base).toContain('color-scheme: light');
    expect(base).toContain('@media (prefers-color-scheme: light)');
    expect(base).toMatch(
      /@media \(prefers-color-scheme: light\)[\s\S]*?:root:not\(\[data-theme\]\)/,
    );
  });

  it('减少动效与强制颜色模式媒体查询生效', () => {
    const base = readWebFile('base.css');
    expect(base).toContain('@media (prefers-reduced-motion: reduce)');
    expect(base).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?transition-duration: 0\.01ms/,
    );
    expect(base).toContain('@media (forced-colors: active)');
    expect(base).toMatch(/@media \(forced-colors: active\)[\s\S]*?Highlight/);
  });

  it('组件与特性样式沿用 CSS 颜色变量', () => {
    expect(readWebFile('components.css')).not.toMatch(
      /#[0-9a-fA-F]{3,8}\b|rgba?\(/,
    );
    expect(readWebFile('features.css')).not.toMatch(
      /#[0-9a-fA-F]{3,8}\b|rgba?\(/,
    );
  });
});

describe('web ui 无障碍结构', () => {
  beforeEach(loadBody);

  it('保留 skip link 与主内容焦点入口', () => {
    expect(document.querySelector('.skip-link')?.getAttribute('href')).toBe(
      '#main-content',
    );
    expect(document.getElementById('main-content')?.tagName).toBe('MAIN');
    expect(document.getElementById('main-content')?.getAttribute('tabindex')).toBe(
      '-1',
    );
  });

  it('标签页具备完整 ARIA 关系且仅活动标签进入 Tab 序列', () => {
    const tablist = document.querySelector('[role="tablist"]');
    expect(tablist?.getAttribute('aria-orientation')).toBe('horizontal');
    const tabs = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    expect(tabs).toHaveLength(7);

    const active = tabs.filter(
      (tab) => tab.getAttribute('aria-selected') === 'true',
    );
    expect(active).toHaveLength(1);
    expect(active[0].getAttribute('tabindex')).toBe('0');

    tabs.forEach((tab) => {
      expect(tab.id).not.toBe('');
      const panelId = tab.getAttribute('aria-controls') || '';
      const panel = document.getElementById(panelId);
      expect(panel).not.toBeNull();
      expect(panel?.getAttribute('role')).toBe('tabpanel');
      expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id);
    });
  });

  it('任务表格滚动区域可聚焦并声明列语义', () => {
    const tableWrap = document.querySelector('.table-wrap');
    expect(tableWrap?.getAttribute('role')).toBe('region');
    expect(tableWrap?.getAttribute('aria-label')).toBe('任务列表');
    expect(tableWrap?.getAttribute('tabindex')).toBe('0');
    const table = document.getElementById('tasks-table');
    expect(table?.getAttribute('aria-rowcount')).toBe('1');
    expect(table?.getAttribute('aria-colcount')).toBe('6');
    expect(table?.querySelector('caption')?.textContent).toContain(
      '下载任务列表',
    );
    const headers = Array.from(document.querySelectorAll('#tasks-table th'));
    expect(headers).toHaveLength(6);
    headers.forEach((header) => {
      expect(header.getAttribute('scope')).toBe('col');
    });
  });

  it('主题选择器提供系统、浅色与深色三种偏好', () => {
    const select = document.getElementById('theme-select');
    expect(select?.tagName).toBe('SELECT');
    expect(select?.closest('label')?.textContent).toContain('主题');
    const values = Array.from(
      select?.querySelectorAll('option') || [],
    ).map((option) => option.getAttribute('value'));
    expect(values).toEqual(['system', 'light', 'dark']);
  });

  it('页面 id 唯一且每个标签页都能找到对应面板', () => {
    const ids = Array.from(document.querySelectorAll('[id]')).map(
      (node) => node.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    tabs.forEach((tab) => {
      const panelId = tab.getAttribute('aria-controls') || '';
      expect(document.getElementById(panelId)).not.toBeNull();
    });
  });

  it('引擎状态与错误提示作为 live 区域', () => {
    const engine = document.getElementById('engine-status');
    expect(engine?.getAttribute('role')).toBe('status');
    expect(engine?.getAttribute('aria-live')).toBe('polite');
    expect(document.getElementById('tasks-error')?.getAttribute('role')).toBe(
      'alert',
    );
    expect(document.getElementById('settings-error')?.getAttribute('role')).toBe(
      'alert',
    );
  });

  it('弹窗声明模态语义与标题描述关联', () => {
    const dialog = document.querySelector('.modal__panel');
    expect(dialog?.getAttribute('role')).toBe('dialog');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.getAttribute('aria-labelledby')).toBe('modal-title');
    expect(dialog?.getAttribute('aria-describedby')).toBe('modal-body');
    expect(dialog?.getAttribute('tabindex')).toBe('-1');
  });
});

describe('web ui 动态元素无障碍属性', () => {
  const ui = loadUi();

  it('任务行进度、选择框与操作按钮带可读名称', () => {
    const row = ui.buildTaskRow(createTask(), false);
    const progress = row.querySelector('.progress');
    expect(progress?.getAttribute('role')).toBe('progressbar');
    expect(progress?.getAttribute('aria-valuemin')).toBe('0');
    expect(progress?.getAttribute('aria-valuemax')).toBe('100');
    expect(progress?.getAttribute('aria-valuenow')).toBe('50');
    expect(progress?.getAttribute('aria-label')).toContain('demo.zip');

    const checkbox = row.querySelector<HTMLInputElement>(
      'input[data-select-gid]',
    );
    expect(checkbox?.getAttribute('aria-label')).toBe('选择任务 demo.zip');

    const buttons = Array.from(
      row.querySelectorAll<HTMLButtonElement>('button[data-action]'),
    );
    expect(buttons.length).toBeGreaterThan(0);
    buttons.forEach((button) => {
      expect(button.getAttribute('aria-label')).toContain('demo.zip');
    });
  });

  it('未知进度不声明 aria-valuenow 并提供未知文本', () => {
    const row = ui.buildTaskRow(
      { ...createTask(), progress: null as unknown as number },
      false,
    );
    const progress = row.querySelector('.progress');
    expect(progress?.getAttribute('role')).toBe('progressbar');
    expect(progress?.hasAttribute('aria-valuenow')).toBe(false);
    expect(progress?.getAttribute('aria-valuetext')).toBe('未知');
  });

  it('渲染任务列表同步表格行数语义', () => {
    const tbody = document.createElement('tbody');
    const empty = document.createElement('div');
    const table = document.createElement('table');
    ui.renderTasks({ tbody, empty, table }, [createTask(), createTask()]);
    expect(table.getAttribute('aria-rowcount')).toBe('3');
    expect(table.getAttribute('aria-colcount')).toBe('6');
    ui.renderTasks({ tbody, empty, table }, []);
    expect(table.getAttribute('aria-rowcount')).toBe('1');
  });
});
