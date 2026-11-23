import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { messagesEn } from '../../../src/renderer/src/features/downloadFiles/i18n/messages.en';
import { messagesZhCN } from '../../../src/renderer/src/features/downloadFiles/i18n/messages.zh-CN';
import { toPseudo } from '../../../src/renderer/src/features/downloadFiles/i18n/pseudo';

/** 中文基准字典 */
export const DICTIONARY_FILE =
  'src/renderer/src/features/downloadFiles/i18n/messages.zh-CN.ts';

/** 字典条目 */
interface DictionaryEntry {
  /** 文案键 */
  key: string;
  /** 中文文案 */
  value: string;
}

/**
 * 读取字典条目并记录重复键
 * @param filePath 字典文件
 * @returns 条目与重复键
 */
const readDictionary = (
  filePath: string,
): { entries: DictionaryEntry[]; duplicates: string[] } => {
  const source = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const entries: DictionaryEntry[] = [];
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isStringLiteral(node.name) ||
        ts.isNoSubstitutionTemplateLiteral(node.name))
    ) {
      const key = node.name.text;
      if (seen.has(key)) {
        duplicates.add(key);
      }
      seen.add(key);
      const initializer = node.initializer;
      if (
        ts.isStringLiteral(initializer) ||
        ts.isNoSubstitutionTemplateLiteral(initializer)
      ) {
        entries.push({ key, value: initializer.text });
      }
    }
    node.forEachChild(visit);
  };
  sourceFile.forEachChild(visit);
  return { entries, duplicates: [...duplicates] };
};

/**
 * 读取占位符编号
 * @param text 文本
 * @returns 编号列表
 */
const readPlaceholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

/**
 * 校验字典键、占位符与英文覆盖
 * @param entries 字典条目
 * @param duplicates 重复键
 * @returns 错误列表
 */
const validateDictionary = (
  entries: DictionaryEntry[],
  duplicates: string[],
): string[] => {
  const errors = duplicates.map((key) => `重复文案键: ${key}`);
  const zhKeys = Object.keys(messagesZhCN).sort();
  const enKeys = Object.keys(messagesEn).sort();
  if (zhKeys.join('\n') !== enKeys.join('\n')) {
    errors.push('中英文文案键不一致');
  }
  for (const entry of entries) {
    if (!entry.value.trim()) {
      errors.push(`空文案: ${entry.key}`);
      continue;
    }
    const keySlots = readPlaceholders(entry.key);
    const valueSlots = readPlaceholders(entry.value);
    const missing = keySlots.filter((item) => !valueSlots.includes(item));
    if (missing.length > 0) {
      errors.push(`占位符缺失: ${entry.key} -> ${missing.join(',')}`);
    }
    if (!(entry.key in messagesEn)) {
      errors.push(`英文资源缺失: ${entry.key}`);
    }
  }
  return errors;
};

/** 生产源码根目录 */
const SOURCE_ROOT = 'src/renderer/src/features/downloadFiles';

/**
 * 递归收集生产源码文件
 * @param directory 目录
 * @returns 文件列表
 */
const listSourceFiles = (directory: string): string[] => {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'i18n') {
        continue;
      }
      files.push(...listSourceFiles(target));
      continue;
    }
    if (!entry.isFile() || !/\.(ts|tsx)$/.test(entry.name)) {
      continue;
    }
    if (entry.name.includes('.test.')) {
      continue;
    }
    files.push(target);
  }
  return files;
};

/**
 * 校验源码中的静态 t()/localized() key 是否已登记
 * @returns 错误列表
 */
const validateSourceKeys = (): string[] => {
  const errors: string[] = [];
  const pattern = /\b(?:t|localized)\(\s*(['"])((?:\\.|(?!\1).)*)\1/g;
  for (const file of listSourceFiles(SOURCE_ROOT)) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(pattern)) {
      const key = match[2]
        .replace(/\\(['"\\])/g, '$1')
        .replace(/\\n/g, '\n');
      if (!(key in messagesZhCN)) {
        errors.push(`源码缺少文案: ${path.relative('.', file)} -> ${key}`);
      }
    }
  }
  return errors;
};

/**
 * 校验伪语言转换结果与边界
 * @returns 错误列表
 */
const validatePseudo = (): string[] => {
  const errors: string[] = [];
  for (const key of Object.keys(messagesZhCN)) {
    const pseudo = toPseudo(key);
    if (!pseudo || pseudo === key) {
      errors.push(`伪语言未转换: ${key}`);
    } else if (!pseudo.startsWith('[') || !pseudo.endsWith(']')) {
      errors.push(`伪语言缺少边界: ${key}`);
    }
  }
  return errors;
};

/**
 * 运行资源完整性与伪语言检查
 * @returns 错误列表
 */
export const validateResources = (): string[] => {
  const dictionary = readDictionary(DICTIONARY_FILE);
  return [
    ...validateDictionary(dictionary.entries, dictionary.duplicates),
    ...validateSourceKeys(),
    ...validatePseudo(),
  ];
};
