/**
 * @jest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/** Web 静态目录 */
const webDir = path.join(__dirname, '..', 'web');
/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 国际化接口 */
interface I18nShape {
  /** 翻译 */
  t: (source: string, params?: Record<string, unknown> | unknown[]) => string;
  /** 应用语言 */
  apply: (locale: string) => string;
  /** 设置语言 */
  setLocale: (locale: string) => string;
  /** 读取语言 */
  getLocale: () => string;
  /** 支持语言 */
  getLocales: () => string[];
  /** 翻译源文案 */
  translate: (source: string) => string;
  /** 翻译子树 */
  translateDom: (root: Node) => void;
  /** 默认语言 */
  defaultLocale: string;
}

/** 英文资源包 */
interface MessagePack {
  en: Record<string, string>;
  fragments: Array<[string, string]>;
}

/**
 * 读取 Web 静态文件
 * @param name 文件名
 * @returns 文件内容
 */
const readWebFile = (name: string): string =>
  fs.readFileSync(path.join(webDir, name), 'utf8');

/**
 * 加载国际化脚本
 * @returns 国际化接口
 */
const loadI18n = (): I18nShape => {
  requireWeb('../web/i18n.messages.js');
  requireWeb('../web/i18n.js');
  return (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
};

/**
 * 读取英文资源包
 * @returns 资源包
 */
const readMessages = (): MessagePack =>
  (window as unknown as { YunaI18nMessages: MessagePack }).YunaI18nMessages;

/** 中文字符匹配 */
const HAN = /[\u4e00-\u9fff]/;

beforeAll(() => {
  document.body.innerHTML = `
    <span id="label">下载任务</span>
    <button id="action" aria-label="刷新">刷新</button>
    <input id="path" placeholder="输入绝对路径后回车" />
    <select id="locale-select">
      <option value="zh-CN">简体中文</option>
      <option value="en">English</option>
    </select>
  `;
  loadI18n();
});

beforeEach(() => {
  window.localStorage.clear();
  const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
  i18n.setLocale('zh-CN');
  document.getElementById('label')!.textContent = '下载任务';
  document.getElementById('action')!.setAttribute('aria-label', '刷新');
  document.getElementById('path')!.setAttribute(
    'placeholder',
    '输入绝对路径后回车',
  );
  const select = document.getElementById('locale-select') as HTMLSelectElement;
  select.value = 'zh-CN';
});

describe('web i18n', () => {
  it('默认中文且支持中英文语言列表', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    expect(i18n.defaultLocale).toBe('zh-CN');
    expect(i18n.getLocale()).toBe('zh-CN');
    expect(i18n.getLocales()).toEqual(['zh-CN', 'en']);
    expect(i18n.t('下载任务')).toBe('下载任务');
  });

  it('英文精确命中并插值占位符', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    i18n.setLocale('en');
    expect(i18n.t('下载任务')).toBe('Downloads');
    expect(i18n.t('第 {0} / {1} 页 · 共 {2} 条', [2, 3, 120])).toContain(
      'Page 2 / 3',
    );
    expect(i18n.t('选择任务 {0}', { 0: 'demo.zip' })).toBe(
      'Select task demo.zip',
    );
  });

  it('片段翻译保留占位符且不吞掉参数', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    i18n.setLocale('en');
    expect(i18n.translate('第 {0} / {1} 页 · 共 {2} 条')).toBe(
      'Page {0} / {1} · {2}',
    );
    expect(i18n.translate('{0} 下载进度')).toBe('{0} download progress');
    expect(i18n.t('选择任务 {0}', { 0: 'demo.zip' })).toBe(
      'Select task demo.zip',
    );
    expect(i18n.t('完全未知 {0}', ['x'])).toBe('完全未知 x');
  });

  it('保留首尾空白的静态文本也能翻译并回切', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    const node = document.createElement('span');
    node.textContent = '\n          历史记录\n        ';
    document.body.appendChild(node);
    i18n.setLocale('en');
    expect(node.textContent).toBe('\n          History\n        ');
    i18n.setLocale('zh-CN');
    expect(node.textContent).toBe('\n          历史记录\n        ');
    node.remove();
  });

  it('动态文本与属性变更后按新源文案翻译', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    i18n.setLocale('en');
    const button = document.createElement('button');
    button.setAttribute('aria-label', '刷新');
    i18n.translateDom(button);
    expect(button.getAttribute('aria-label')).toBe('Refresh');
    button.setAttribute('aria-label', '关闭');
    i18n.translateDom(button);
    expect(button.getAttribute('aria-label')).toBe('Close');

    const text = document.createTextNode('刷新');
    i18n.translateDom(text);
    expect(text.nodeValue).toBe('Refresh');
    text.nodeValue = '关闭';
    i18n.translateDom(text);
    expect(text.nodeValue).toBe('Close');
  });

  it('动态拼接片段按规则翻译', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    i18n.setLocale('en');
    expect(i18n.t('显示 12 / 共 48 条')).toBe('Showing 12 / 48');
    expect(i18n.t('已选择 3 个任务')).toBe('Selected 3 tasks');
    expect(i18n.t('当前生效：下载 1 MB/s，上传 2 MB/s')).toBe(
      'Effective: download 1 MB/s, upload 2 MB/s',
    );
  });

  it('批量停止做种与媒体清理使用完整模板翻译', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    i18n.setLocale('en');
    expect(
      i18n.t(
        '将停止所选 {count} 个任务的做种，任务记录与本地文件会保留，是否继续？',
        { count: 2 },
      ),
    ).toBe(
      'This stops seeding the selected 2 tasks. Task records and local files are kept. Continue?',
    );
    expect(
      i18n.t(
        '将清理已完成、失败和已取消的媒体任务记录，不删除输出文件，是否继续？',
      ),
    ).toBe(
      'This clears completed, failed, and cancelled media task records. Output files are not deleted. Continue?',
    );
  });

  it('缺失条目回退源文案', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    i18n.setLocale('en');
    expect(i18n.t('完全未知文案')).toBe('完全未知文案');
  });

  it('翻译静态文本与无障碍属性并可回切', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    i18n.setLocale('en');
    expect(document.getElementById('label')?.textContent).toBe('Downloads');
    expect(document.getElementById('action')?.getAttribute('aria-label')).toBe(
      'Refresh',
    );
    expect(document.getElementById('path')?.getAttribute('placeholder')).toBe(
      'Enter an absolute path and press Enter',
    );

    i18n.setLocale('zh-CN');
    expect(document.getElementById('label')?.textContent).toBe('下载任务');
    expect(document.getElementById('action')?.getAttribute('aria-label')).toBe(
      '刷新',
    );
    expect(document.getElementById('path')?.getAttribute('placeholder')).toBe(
      '输入绝对路径后回车',
    );
  });

  it('持久化语言并广播切换事件', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    const listener = jest.fn();
    window.addEventListener('yuna:locale-changed', listener);
    i18n.setLocale('en');
    expect(window.localStorage.getItem('yuna.headless.locale')).toBe('en');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(document.documentElement.lang).toBe('en');
    window.removeEventListener('yuna:locale-changed', listener);
  });

  it('非法语言回退默认语言', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    expect(i18n.apply('fr-FR')).toBe('zh-CN');
    expect(i18n.getLocale()).toBe('zh-CN');
  });

  it('语言下拉切换生效', () => {
    const i18n = (window as unknown as { YunaI18n: I18nShape }).YunaI18n;
    const select = document.getElementById('locale-select') as HTMLSelectElement;
    select.value = 'en';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(i18n.getLocale()).toBe('en');
    expect(window.localStorage.getItem('yuna.headless.locale')).toBe('en');
  });

  it('英文资源覆盖 Web 全部可见中文文案', () => {
    const pack = readMessages();
    const missing: string[] = [];
    const files = fs
      .readdirSync(webDir)
      .filter((name) => name.endsWith('.js') && name !== 'i18n.messages.js');
    files.forEach((name) => {
      const source = readWebFile(name);
      const literalRe = /(['"`])((?:(?!\1).)*)\1/g;
      let match = literalRe.exec(source);
      while (match) {
        const value = match[2];
        if (HAN.test(value) && !Object.prototype.hasOwnProperty.call(pack.en, value)) {
          const covered = pack.fragments.some(([fragment]) =>
            value.includes(fragment),
          );
          if (!covered) {
            missing.push(`${name}: ${value}`);
          }
        }
        match = literalRe.exec(source);
      }
    });
    const html = readWebFile('index.html');
    const textRe = />([^<>]*)</g;
    let textMatch = textRe.exec(html);
    while (textMatch) {
      const value = textMatch[1].replace(/\s+/g, ' ').trim();
      if (
        value &&
        HAN.test(value) &&
        !Object.prototype.hasOwnProperty.call(pack.en, value)
      ) {
        missing.push(`index.html: ${value}`);
      }
      textMatch = textRe.exec(html);
    }
    const attrRe = /(aria-label|placeholder|title|alt)="([^"]*)"/g;
    let attrMatch = attrRe.exec(html);
    while (attrMatch) {
      const value = attrMatch[2];
      if (
        HAN.test(value) &&
        !Object.prototype.hasOwnProperty.call(pack.en, value)
      ) {
        missing.push(`index.html attr: ${value}`);
      }
      attrMatch = attrRe.exec(html);
    }
    expect(missing).toEqual([]);
  });
});
