import fs from 'node:fs';
import path from 'node:path';
import { parseDictionaryKeys } from './lib/i18nUsage/dictionary';
import { buildProjectIndex } from './lib/i18nUsage/files';
import { collectRegisteredUsages } from './lib/i18nUsage/registration';
import { buildReport } from './lib/i18nUsage/report';
import { scanProject } from './lib/i18nUsage/scanner';
import type { UsageAnalysis } from './lib/i18nUsage/types';

/** 字典相对路径 */
const DICTIONARY_RELATIVE =
  'src/renderer/src/features/downloadFiles/i18n/messages.zh-CN.ts';

/** 扫描相对路径 */
const SCAN_ROOT_RELATIVE = 'src/renderer';

/** 下载中心 i18n 目录相对路径 */
const I18N_DIR_RELATIVE = 'src/renderer/src/features/downloadFiles/i18n';

/** 报告相对路径 */
const REPORT_RELATIVE = 'docs/i18n-usage-report.md';

/** 运行结果 */
export interface I18nUsageRunResult {
  /** 分析结果 */
  analysis: UsageAnalysis;
  /** 报告绝对路径 */
  reportPath: string;
}

/**
 * 查找项目根目录
 * @param startDirectory 起始目录
 * @returns 项目根目录
 */
export const findRepoRoot = (startDirectory: string): string => {
  let current = path.resolve(startDirectory);
  while (true) {
    const packageJsonPath = path.join(current, 'package.json');
    const rendererPath = path.join(current, SCAN_ROOT_RELATIVE);
    if (fs.existsSync(packageJsonPath) && fs.existsSync(rendererPath)) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      throw new Error(`无法从 ${startDirectory} 向上找到项目根目录`);
    }
    current = parent;
  }
};

/**
 * 执行 i18n 使用率分析并写入报告
 * @param rootDir 项目根目录
 * @returns 运行结果
 */
export const runI18nUsage = (rootDir: string): I18nUsageRunResult => {
  const dictionaryPath = path.join(rootDir, DICTIONARY_RELATIVE);
  const scanRoot = path.join(rootDir, SCAN_ROOT_RELATIVE);
  const i18nDir = path.join(rootDir, I18N_DIR_RELATIVE);
  const reportPath = path.join(rootDir, REPORT_RELATIVE);
  const dictionary = parseDictionaryKeys(fs.readFileSync(dictionaryPath, 'utf8'), dictionaryPath);
  const index = buildProjectIndex({
    rootDir,
    scanRoot,
    i18nDir,
    dictionaryFilePath: dictionaryPath,
  });
  const analysis = scanProject(index, dictionary.keys, dictionary.duplicates);
  const registeredUsages = collectRegisteredUsages({
    rootDir,
    dictionaryKeys: new Set(dictionary.keys),
  });
  analysis.registeredUsages = registeredUsages;
  analysis.staticUsages.push(...registeredUsages);
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, buildReport(analysis), 'utf8');
  return { analysis, reportPath };
};

/**
 * 输出运行摘要
 * @param rootDir 项目根目录
 * @param result 运行结果
 */
const printSummary = (rootDir: string, result: I18nUsageRunResult): void => {
  const { analysis, reportPath } = result;
  const dictionarySet = new Set(analysis.dictionaryKeys);
  const dictionarySize = dictionarySet.size;
  const staticKeys = new Set(
    analysis.staticUsages
      .map((usage) => usage.key)
      .filter((key) => dictionarySet.has(key)),
  );
  const unused = analysis.dictionaryKeys.filter((key) => !staticKeys.has(key)).length;
  const percent =
    dictionarySize === 0 ? '0.0%' : `${((staticKeys.size / dictionarySize) * 100).toFixed(1)}%`;
  console.log(`字典 key: ${dictionarySize}`);
  console.log(`静态引用 key: ${staticKeys.size} (${percent})`);
  console.log(`补充登记 key: ${new Set(analysis.registeredUsages.map((usage) => usage.key)).size}`);
  console.log(`未使用 key: ${unused}`);
  console.log(`动态用法: ${analysis.dynamicUsages.length}`);
  console.log(`未登记字面量: ${analysis.unregisteredLiterals.length}`);
  console.log(`报告已生成: ${path.relative(rootDir, reportPath).split(path.sep).join('/')}`);
};

/** 是否为直接运行 */
const isDirectRun = /i18n-usage\.[cm]?[jt]s$/.test(path.basename(process.argv[1] ?? ''));

if (isDirectRun) {
  try {
    const rootDir = findRepoRoot(process.cwd());
    printSummary(rootDir, runI18nUsage(rootDir));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
