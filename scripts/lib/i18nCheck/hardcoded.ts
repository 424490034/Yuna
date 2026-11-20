import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** 扫描根目录 */
export const SCAN_ROOT = 'src/renderer/src/features/downloadFiles';

/** 测试目录不纳入硬编码检查 */
export const IGNORED_DIRS = ['__tests__'];

/** 无需翻译的技术名词与单位 */
const TECHNICAL_TEXTS = new Set([
  'RPC',
  'Aria2',
  'GID',
  'Tracker',
  'NAT',
  'CDN',
  'FFmpeg',
  'FFprobe',
  'BT',
  'UPnP',
  'NAT-PMP',
  'PCP',
  'PAC',
  'SOCKS5',
  '/s',
  'B',
  's',
  'v',
]);

/** 需要检查硬编码的属性名 */
export const TEXT_ATTRIBUTES = new Set([
  'title',
  'placeholder',
  'aria-label',
  'ariaLabel',
  'label',
  'description',
  'desc',
  'okText',
  'cancelText',
  'emptyText',
]);

/**
 * 判断文本是否需要翻译
 * @param text 规范化文本
 * @returns 是否为硬编码文案
 */
const isHardcodedText = (text: string): boolean =>
  Boolean(text) &&
  /[A-Za-z]/.test(text) &&
  !TECHNICAL_TEXTS.has(text) &&
  !/^https?:\/\//.test(text);

/**
 * 递归列出待扫描文件
 * @param directory 目录
 * @returns 文件列表
 */
export const listSourceFiles = (directory: string): string[] => {
  const result: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (IGNORED_DIRS.includes(entry.name)) {
      continue;
    }
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...listSourceFiles(fullPath));
    } else if (entry.name.endsWith('.tsx')) {
      result.push(fullPath);
    }
  }
  return result;
};

/**
 * 记录一条硬编码问题
 * @param errors 错误列表
 * @param filePath 文件路径
 * @param sourceFile 源文件
 * @param node 节点
 * @param label 描述
 */
const pushViolation = (
  errors: string[],
  filePath: string,
  sourceFile: ts.SourceFile,
  node: ts.Node,
  label: string,
): void => {
  const position = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  );
  const relative = path.relative(process.cwd(), filePath);
  errors.push(`${relative}:${position.line + 1} ${label}`);
};

/**
 * 扫描单个源码中的硬编码 JSX 文案与文本属性
 * @param filePath 文件路径
 * @param source 源码文本
 * @returns 错误列表
 */
export const validateHardcodedSource = (
  filePath: string,
  source: string,
): string[] => {
  const errors: string[] = [];
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      const text = node.getText(sourceFile).replace(/\s+/g, ' ').trim();
      if (isHardcodedText(text)) {
        pushViolation(errors, filePath, sourceFile, node, `硬编码文案: ${text}`);
      }
    }
    if (ts.isJsxAttribute(node)) {
      const initializer = node.initializer;
      if (initializer && ts.isStringLiteral(initializer)) {
        const name = node.name.getText(sourceFile);
        const text = initializer.text.trim();
        if (TEXT_ATTRIBUTES.has(name) && isHardcodedText(text)) {
          pushViolation(
            errors,
            filePath,
            sourceFile,
            node,
            `硬编码属性 ${name}: ${text}`,
          );
        }
      }
    }
    node.forEachChild(visit);
  };
  sourceFile.forEachChild(visit);
  return errors;
};

/**
 * 扫描硬编码 JSX 文案与文本属性
 * @returns 错误列表
 */
export const validateHardcodedText = (): string[] => {
  const errors: string[] = [];
  for (const filePath of listSourceFiles(SCAN_ROOT)) {
    const source = fs.readFileSync(filePath, 'utf8');
    errors.push(...validateHardcodedSource(filePath, source));
  }
  return errors;
};
