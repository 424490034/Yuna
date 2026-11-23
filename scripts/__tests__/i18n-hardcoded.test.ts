import fs from 'node:fs';
import path from 'node:path';
import {
  IGNORED_DIRS,
  SCAN_ROOT,
  listSourceFiles,
  validateHardcodedSource,
  validateHardcodedText,
} from '../lib/i18nCheck/hardcoded';

/** 迁移模块目录名，必须纳入硬编码检查 */
const COVERED_MODULES = ['AddTaskDialog', 'Notifications', 'Plugins'];

/** 测试用文件路径 */
const fixturePath = path.join(
  SCAN_ROOT,
  'components',
  'AddTaskDialog',
  'Fixture.tsx',
);

/** 将路径统一为斜杠形式 */
const toPosix = (filePath: string): string =>
  filePath.replace(/\\/g, '/');

describe('下载中心硬编码检查', () => {
  it('迁移模块不再被排除', () => {
    for (const moduleName of COVERED_MODULES) {
      expect(IGNORED_DIRS).not.toContain(moduleName);
    }
  });

  it('扫描范围包含 AddTaskDialog、Notifications 与 Plugins', () => {
    const files = listSourceFiles(SCAN_ROOT).map(toPosix);
    for (const moduleName of COVERED_MODULES) {
      expect(files.some((file) => file.includes(`/${moduleName}/`))).toBe(true);
    }
  });

  it('识别 JSX 文案与用户可见属性', () => {
    const source = [
      'export const Fixture = () => (',
      '  <button',
      '    type="button"',
      '    title="Hardcoded title"',
      '    aria-label="Hardcoded aria"',
      '    ariaLabel="Hardcoded aria label"',
      '    placeholder="Hardcoded placeholder"',
      '    okText="Hardcoded ok"',
      '    cancelText="Hardcoded cancel"',
      '    emptyText="Hardcoded empty"',
      '  >',
      '    Hardcoded text',
      '  </button>',
      ');',
    ].join('\n');
    const errors = validateHardcodedSource(fixturePath, source);
    expect(errors).toHaveLength(8);
    expect(errors.some((item) => item.includes('Hardcoded text'))).toBe(true);
    expect(errors.some((item) => item.includes('Hardcoded aria'))).toBe(true);
    expect(errors.some((item) => item.includes('Hardcoded ok'))).toBe(true);
  });

  it('不误报已翻译文案与技术标识', () => {
    const source = [
      'export const Fixture = () => (',
      '  <button',
      '    type="button"',
      '    title={t("New task")}',
      '    aria-label={t("Close")}',
      '  >',
      '    {t("Download")}',
      '  </button>',
      ');',
    ].join('\n');
    expect(validateHardcodedSource(fixturePath, source)).toEqual([]);
  });

  it('当前生产源码没有硬编码文案', () => {
    expect(validateHardcodedText()).toEqual([]);
  });

  it('迁移模块源码可被逐文件读取且无违规', () => {
    const files = listSourceFiles(SCAN_ROOT).map(toPosix);
    for (const moduleName of COVERED_MODULES) {
      const targets = files.filter((file) => file.includes(`/${moduleName}/`));
      expect(targets.length).toBeGreaterThan(0);
      for (const file of targets) {
        const absolute = path.resolve(file);
        const source = fs.readFileSync(absolute, 'utf8');
        expect(validateHardcodedSource(absolute, source)).toEqual([]);
      }
    }
  });
});
