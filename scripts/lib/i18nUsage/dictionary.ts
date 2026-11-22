import ts from 'typescript';
import type { DictionaryParseResult } from './types';

/**
 * 读取属性名文本
 * @param name 属性名节点
 * @returns 属性名文本或 null
 */
export const getPropertyNameText = (name: ts.PropertyName): string | null => {
  if (
    ts.isStringLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name) ||
    ts.isNumericLiteral(name)
  ) {
    return name.text;
  }
  if (ts.isIdentifier(name)) {
    return name.text;
  }
  return null;
};

/**
 * 定位字典对象字面量
 * @param sourceFile 源文件
 * @param variableName 变量名
 * @returns 对象字面量或 null
 */
const findDictionaryObject = (
  sourceFile: ts.SourceFile,
  variableName: string,
): ts.ObjectLiteralExpression | null => {
  let found: ts.ObjectLiteralExpression | null = null;
  sourceFile.forEachChild((node) => {
    if (!ts.isVariableStatement(node)) {
      return;
    }
    for (const declaration of node.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== variableName) {
        continue;
      }
      if (declaration.initializer && ts.isObjectLiteralExpression(declaration.initializer)) {
        found = declaration.initializer;
      }
    }
  });
  return found;
};

/**
 * 解析字典 key
 * @param source 字典源码
 * @param fileName 文件名
 * @param variableName 字典变量名
 * @returns 解析结果
 */
export const parseDictionaryKeys = (
  source: string,
  fileName = 'messages.zh-CN.ts',
  variableName = 'messagesZhCN',
): DictionaryParseResult => {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const objectLiteral = findDictionaryObject(sourceFile, variableName);
  if (!objectLiteral) {
    throw new Error(`在 ${fileName} 中未找到字典对象 ${variableName}`);
  }
  const keys: string[] = [];
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const property of objectLiteral.properties) {
    if (!ts.isPropertyAssignment(property)) {
      continue;
    }
    const key = getPropertyNameText(property.name);
    if (key === null) {
      continue;
    }
    if (seen.has(key)) {
      duplicates.add(key);
      continue;
    }
    seen.add(key);
    keys.push(key);
  }
  return { keys, duplicates: [...duplicates].sort() };
};
