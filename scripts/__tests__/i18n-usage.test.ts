import path from 'node:path';
import { parseDictionaryKeys } from '../lib/i18nUsage/dictionary';
import {
  createFileRecord,
  createProjectIndex,
} from '../lib/i18nUsage/files';
import { getKeyPrefix, isTechnicalLocalizedValue } from '../lib/i18nUsage/report';
import { scanProject } from '../lib/i18nUsage/scanner';

/** 项目根目录 */
const rootDir = process.cwd();

/** i18n 目录 */
const i18nDir = path.join(
  rootDir,
  'src/renderer/src/features/downloadFiles/i18n',
);

/** 测试源码路径 */
const fixturePath = path.join(
  rootDir,
  'src/renderer/src/features/downloadFiles/pages/__i18n-usage-fixture__.tsx',
);

/**
 * 创建测试用使用率分析
 * @param source 源码
 * @param dictionaryKeys 字典 key
 * @returns 分析结果
 */
const analyzeFixture = (source: string, dictionaryKeys: string[]) => {
  const record = createFileRecord({
    filePath: fixturePath,
    sourceText: source,
    rootDir,
    i18nDir,
  });
  const index = createProjectIndex([record]);
  return scanProject(index, dictionaryKeys);
};

describe('i18n usage 工具', () => {
  it('解析字典 key 时处理转义与重复项', () => {
    const source = String.raw`export const messagesZhCN: Record<string, string> = {
  "Say \"hi\"": "你好",
  'Back\\slash': '反斜杠',
  "Dup": "1",
  Dup: "2",
};`;
    const result = parseDictionaryKeys(source);
    expect(result.keys).toEqual(['Say "hi"', 'Back\\slash', 'Dup']);
    expect(result.duplicates).toEqual(['Dup']);
  });

  it('识别静态 key、动态常量和 localized 值', () => {
    const analysis = analyzeFixture(
      `import { t, localized } from '../i18n';
const LABELS: Record<string, string> = { a: 'Alpha', b: 'Beta' };
const OPTIONS = [{ labelKey: 'Alpha' }];
const literalKey = 'Hello';
const one = t(literalKey);
const two = t(LABELS[flag]);
const weak = t(option.labelKey);
const three = localized({ title: 'Title', icon: <Icon />, count: 3, value: 'off' });
const four = t('Missing key');
`,
      ['Hello', 'Title', 'Alpha', 'Beta'],
    );

    expect(analysis.staticUsages.map((usage) => usage.key).sort()).toEqual([
      'Hello',
      'Missing key',
      'Title',
      'off',
    ]);
    expect(analysis.dynamicUsages).toHaveLength(2);
    expect(analysis.dynamicUsages[0].confidence).toBe('strong');
    expect(analysis.dynamicUsages[0].candidates).toEqual(['Alpha', 'Beta']);
    expect(analysis.dynamicUsages[1].confidence).toBe('weak');
    expect(analysis.dynamicUsages[1].candidates).toEqual(['Alpha']);
    expect(
      analysis.unregisteredLiterals.map((literal) => literal.value).sort(),
    ).toEqual(['Missing key', 'off']);
    expect(analysis.apiCallCount).toBe(5);
  });

  it('按前缀分组并区分技术值', () => {
    expect(getKeyPrefix('Delete "{0}" and its files?')).toBe('Delete');
    expect(getKeyPrefix(', {0} importable')).toBe('importable');
    expect(getKeyPrefix('  · Recovered {0}')).toBe('Recovered');
    expect(isTechnicalLocalizedValue('dashboard')).toBe(true);
    expect(isTechnicalLocalizedValue('Dashboard')).toBe(false);
    expect(isTechnicalLocalizedValue('简体中文')).toBe(false);
    expect(isTechnicalLocalizedValue('builtin:multiline-url')).toBe(true);
  });
});
