import ts from 'typescript';
import type {
  DynamicUsage,
  FileRecord,
  ProjectIndex,
  SourcePosition,
  StaticUsage,
  UnregisteredLiteral,
  UsageAnalysis,
} from './types';
import {
  classifyDynamicExpression,
  extractStaticKeys,
  resolveConstantExpression,
  unwrapExpression,
} from './resolver';

/** 待扫描调用类型 */
type I18nApi = 't' | 'localized';

/**
 * 读取节点位置
 * @param record 文件记录
 * @param node 节点
 * @returns 源码位置
 */
const getPosition = (record: FileRecord, node: ts.Node): SourcePosition => {
  const position = record.sourceFile.getLineAndCharacterOfPosition(node.getStart(record.sourceFile));
  return {
    file: record.relativePath,
    line: position.line + 1,
    column: position.character + 1,
  };
};

/**
 * 压缩表达式文本
 * @param record 文件记录
 * @param node 节点
 * @returns 单行表达式
 */
const getExpressionText = (record: FileRecord, node: ts.Node): string =>
  node
    .getText(record.sourceFile)
    .replace(/\s+/g, ' ')
    .trim();

/**
 * 识别调用所属 i18n API
 * @param call 调用表达式
 * @param record 文件记录
 * @returns API 类型或 null
 */
const getCallApi = (call: ts.CallExpression, record: FileRecord): I18nApi | null => {
  const callee = unwrapExpression(call.expression);
  if (ts.isIdentifier(callee)) {
    if (record.tAliases.has(callee.text)) {
      return 't';
    }
    if (record.localizedAliases.has(callee.text)) {
      return 'localized';
    }
    return null;
  }
  if (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    record.namespaceAliases.has(callee.expression.text)
  ) {
    if (callee.name.text === 't' || callee.name.text === 'localized') {
      return callee.name.text;
    }
  }
  return null;
};

/**
 * 判断 localized 值是否不需要翻译
 * @param node 表达式
 * @returns 是否忽略
 */
const isIgnoredLocalizedValue = (node: ts.Expression): boolean => {
  if (
    ts.isNumericLiteral(node) ||
    ts.isBigIntLiteral(node) ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    ts.isRegularExpressionLiteral(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isClassExpression(node) ||
    ts.isNewExpression(node) ||
    ts.isJsxElement(node) ||
    ts.isJsxSelfClosingElement(node) ||
    ts.isJsxFragment(node) ||
    ts.isPrefixUnaryExpression(node)
  ) {
    return true;
  }
  if (
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword
  ) {
    return true;
  }
  if (ts.isIdentifier(node) && /^[A-Z]/.test(node.text)) {
    return true;
  }
  return (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    /^[A-Z]/.test(node.expression.text)
  );
};

/**
 * 扫描项目 i18n 使用情况
 * @param index 项目索引
 * @param dictionaryKeys 字典 key 列表
 * @param duplicateKeys 重复 key 列表
 * @returns 使用率分析结果
 */
export const scanProject = (
  index: ProjectIndex,
  dictionaryKeys: string[],
  duplicateKeys: string[] = [],
): UsageAnalysis => {
  const dictionarySet = new Set(dictionaryKeys);
  const staticUsages: StaticUsage[] = [];
  const dynamicUsages: DynamicUsage[] = [];
  const unregisteredLiterals: UnregisteredLiteral[] = [];
  const sourceLiterals = new Set<string>();
  let fileCount = 0;
  let testFileCount = 0;
  let apiCallCount = 0;

  const recordStatic = (
    record: FileRecord,
    node: ts.Node,
    api: I18nApi,
    key: string,
  ): void => {
    staticUsages.push({
      ...getPosition(record, node),
      api,
      key,
      isTest: record.isTest,
    });
    if (!dictionarySet.has(key)) {
      unregisteredLiterals.push({
        ...getPosition(record, node),
        api,
        value: key,
        isTest: record.isTest,
      });
    }
  };

  const recordDynamic = (
    record: FileRecord,
    node: ts.Node,
    api: I18nApi,
    classification: DynamicUsage['classification'],
    candidates: string[],
    confidence: DynamicUsage['confidence'],
  ): void => {
    dynamicUsages.push({
      ...getPosition(record, node),
      api,
      expression: getExpressionText(record, node),
      classification,
      candidates,
      confidence,
    });
  };

  for (const record of index.orderedFiles) {
    if (record.isImplementation) {
      continue;
    }
    if (record.isTest) {
      testFileCount += 1;
    } else {
      fileCount += 1;
    }
    for (const literal of record.stringLiterals) {
      sourceLiterals.add(literal);
    }

    const visitLocalizedValue = (value: ts.Expression): void => {
      const node = unwrapExpression(value);
      if (ts.isObjectLiteralExpression(node)) {
        for (const property of node.properties) {
          if (ts.isPropertyAssignment(property)) {
            visitLocalizedValue(property.initializer);
          } else if (ts.isSpreadAssignment(property)) {
            const resolved = resolveConstantExpression(
              property.expression,
              record,
              index,
              new Set<ts.Node>(),
            );
            if (
              resolved &&
              (ts.isObjectLiteralExpression(unwrapExpression(resolved)) ||
                ts.isArrayLiteralExpression(unwrapExpression(resolved)))
            ) {
              visitLocalizedValue(resolved);
            } else {
              recordDynamic(
                record,
                property,
                'localized',
                'localized 展开表达式（未识别）',
                [],
                'manual',
              );
            }
          }
        }
        return;
      }
      if (ts.isArrayLiteralExpression(node)) {
        for (const element of node.elements) {
          if (ts.isSpreadElement(element)) {
            const resolved = resolveConstantExpression(
              element.expression,
              record,
              index,
              new Set<ts.Node>(),
            );
            if (
              resolved &&
              (ts.isObjectLiteralExpression(unwrapExpression(resolved)) ||
                ts.isArrayLiteralExpression(unwrapExpression(resolved)))
            ) {
              visitLocalizedValue(resolved);
            } else {
              recordDynamic(
                record,
                element,
                'localized',
                'localized 展开表达式（未识别）',
                [],
                'manual',
              );
            }
            continue;
          }
          visitLocalizedValue(element as ts.Expression);
        }
        return;
      }
      if (isIgnoredLocalizedValue(node)) {
        return;
      }
      const keys = extractStaticKeys(node, record, index);
      if (keys) {
        for (const key of new Set(keys)) {
          recordStatic(record, node, 'localized', key);
        }
        return;
      }
      const resolved = resolveConstantExpression(node, record, index, new Set<ts.Node>());
      if (resolved && resolved !== node) {
        const resolvedNode = unwrapExpression(resolved);
        if (
          ts.isObjectLiteralExpression(resolvedNode) ||
          ts.isArrayLiteralExpression(resolvedNode)
        ) {
          visitLocalizedValue(resolvedNode);
          return;
        }
        if (isIgnoredLocalizedValue(resolvedNode)) {
          return;
        }
      }
      const dynamic = classifyDynamicExpression(node, record, index, dictionarySet);
      recordDynamic(
        record,
        node,
        'localized',
        `localized 参数非字面量：${dynamic.classification}`,
        dynamic.candidates,
        dynamic.confidence,
      );
    };

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const api = getCallApi(node, record);
        if (api) {
          apiCallCount += 1;
          const argument = node.arguments[0];
          if (!argument) {
            recordDynamic(record, node, api, '缺少 key 参数', [], 'manual');
          } else if (api === 'localized') {
            visitLocalizedValue(argument);
          } else {
            const staticKeys = extractStaticKeys(argument, record, index);
            if (staticKeys) {
              for (const key of new Set(staticKeys)) {
                recordStatic(record, argument, 't', key);
              }
            } else {
              const dynamic = classifyDynamicExpression(argument, record, index, dictionarySet);
              recordDynamic(
                record,
                argument,
                't',
                dynamic.classification,
                dynamic.candidates,
                dynamic.confidence,
              );
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(record.sourceFile);
  }

  return {
    dictionaryKeys,
    duplicateKeys,
    staticUsages,
    registeredUsages: [],
    dynamicUsages,
    unregisteredLiterals,
    sourceLiterals,
    fileCount,
    testFileCount,
    apiCallCount,
  };
};
