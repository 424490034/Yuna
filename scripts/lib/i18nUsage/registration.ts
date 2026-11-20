import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { toRelativePath } from './files';
import type { StaticUsage } from './types';

/** 外部 key 来源定义 */
export interface ExternalKeySource {
  /** 文件相对路径 */
  relativePath: string;
  /** 常量名 */
  constantName: string;
  /** 需要登记为翻译 key 的属性名 */
  propertyNames: string[];
}

/** 外部 key 来源列表 */
export const EXTERNAL_KEY_SOURCES: ExternalKeySource[] = [
  {
    relativePath: 'src/shared/download/commandCatalog.ts',
    constantName: 'DOWNLOAD_COMMANDS',
    propertyNames: ['title', 'description'],
  },
];

/**
 * 查找常量声明中的数组字面量
 * @param sourceFile 源文件
 * @param constantName 常量名
 * @returns 数组字面量或 null
 */
const findConstantArray = (
  sourceFile: ts.SourceFile,
  constantName: string,
): ts.ArrayLiteralExpression | null => {
  let found: ts.ArrayLiteralExpression | null = null;
  const visit = (node: ts.Node): void => {
    if (found) {
      return;
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === constantName &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer)
    ) {
      found = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
};

/** 登记参数 */
export interface CollectRegisteredUsagesOptions {
  /** 项目根目录 */
  rootDir: string;
  /** 字典 key 集合 */
  dictionaryKeys: Set<string>;
}

/**
 * 收集外部常量中已登记的翻译 key
 * @param options 登记参数
 * @returns 静态使用记录
 */
export const collectRegisteredUsages = (
  options: CollectRegisteredUsagesOptions,
): StaticUsage[] => {
  const { rootDir, dictionaryKeys } = options;
  const usages: StaticUsage[] = [];
  const seen = new Set<string>();
  for (const source of EXTERNAL_KEY_SOURCES) {
    const filePath = path.join(rootDir, source.relativePath);
    if (!fs.existsSync(filePath)) {
      continue;
    }
    const relativePath = toRelativePath(rootDir, filePath);
    const sourceText = fs.readFileSync(filePath, 'utf8');
    const sourceFile = ts.createSourceFile(
      filePath,
      sourceText,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
    const array = findConstantArray(sourceFile, source.constantName);
    if (!array) {
      continue;
    }
    for (const element of array.elements) {
      if (!ts.isObjectLiteralExpression(element)) {
        continue;
      }
      for (const property of element.properties) {
        if (!ts.isPropertyAssignment(property)) {
          continue;
        }
        if (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name)) {
          continue;
        }
        if (!source.propertyNames.includes(property.name.text)) {
          continue;
        }
        const initializer = property.initializer;
        if (!ts.isStringLiteral(initializer) && !ts.isNoSubstitutionTemplateLiteral(initializer)) {
          continue;
        }
        const key = initializer.text;
        if (!dictionaryKeys.has(key) || seen.has(key)) {
          continue;
        }
        seen.add(key);
        const position = sourceFile.getLineAndCharacterOfPosition(
          initializer.getStart(sourceFile),
        );
        usages.push({
          file: relativePath,
          line: position.line + 1,
          column: position.character + 1,
          api: 't',
          key,
          isTest: false,
        });
      }
    }
  }
  return usages;
};
