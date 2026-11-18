import ts from 'typescript';
import type { FileRecord, ProjectIndex } from './types';

/** 动态表达式分类结果 */
export interface DynamicClassification {
  /** 分类说明 */
  classification: string;
  /** 候选 key */
  candidates: string[];
  /** 证据强度 */
  confidence: 'strong' | 'weak' | 'manual';
}

/**
 * 去除包装表达式
 * @param expression 表达式
 * @returns 解包后的表达式
 */
export const unwrapExpression = (expression: ts.Expression): ts.Expression => {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  return current;
};

/**
 * 判断是否为字符串字面量
 * @param expression 表达式
 * @returns 是否字符串字面量
 */
const isStringLiteralLike = (
  expression: ts.Expression,
): expression is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
  ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression);

/**
 * 判断调用是否为 localized
 * @param expression 表达式
 * @param record 文件记录
 * @returns 是否 localized 调用
 */
const isLocalizedCall = (expression: ts.Expression, record: FileRecord): boolean => {
  if (!ts.isCallExpression(expression)) {
    return false;
  }
  const callee = unwrapExpression(expression.expression);
  if (ts.isIdentifier(callee)) {
    return record.localizedAliases.has(callee.text);
  }
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    record.namespaceAliases.has(callee.expression.text) &&
    callee.name.text === 'localized'
  );
};

/**
 * 按属性名读取对象字面量属性值
 * @param objectLiteral 对象字面量
 * @param propertyName 属性名
 * @returns 属性初始化表达式或 null
 */
const getObjectProperty = (
  objectLiteral: ts.ObjectLiteralExpression,
  propertyName: string,
): ts.Expression | null => {
  for (const property of objectLiteral.properties) {
    if (!ts.isPropertyAssignment(property)) {
      continue;
    }
    if (
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text === propertyName
    ) {
      return property.initializer;
    }
  }
  return null;
};

/**
 * 解析常量表达式
 * @param expression 表达式
 * @param record 当前文件记录
 * @param index 项目索引
 * @param seen 已访问节点
 * @returns 常量表达式或 null
 */
export const resolveConstantExpression = (
  expression: ts.Expression,
  record: FileRecord,
  index: ProjectIndex,
  seen: Set<ts.Node>,
): ts.Expression | null => {
  const node = unwrapExpression(expression);
  if (seen.has(node)) {
    return null;
  }
  seen.add(node);
  if (
    isStringLiteralLike(node) ||
    ts.isNumericLiteral(node) ||
    ts.isObjectLiteralExpression(node) ||
    ts.isArrayLiteralExpression(node) ||
    isLocalizedCall(node, record)
  ) {
    return node;
  }
  if (ts.isIdentifier(node)) {
    const local = record.localConstants.get(node.text);
    if (local) {
      return resolveConstantExpression(local, record, index, seen);
    }
    const binding = record.imports.get(node.text);
    if (!binding || binding.isNamespace) {
      return null;
    }
    const target = index.files.get(binding.sourcePath);
    const exported = target?.exportedConstants.get(binding.importedName);
    if (!target || !exported) {
      return null;
    }
    return resolveConstantExpression(exported, target, index, seen);
  }
  if (ts.isPropertyAccessExpression(node)) {
    const base = resolveConstantExpression(node.expression, record, index, seen);
    if (base && ts.isObjectLiteralExpression(base)) {
      return getObjectProperty(base, node.name.text);
    }
    return null;
  }
  if (ts.isElementAccessExpression(node)) {
    const argument = unwrapExpression(node.argumentExpression);
    if (!ts.isStringLiteral(argument) && !ts.isNumericLiteral(argument)) {
      return null;
    }
    const base = resolveConstantExpression(node.expression, record, index, seen);
    if (base && ts.isObjectLiteralExpression(base)) {
      return getObjectProperty(base, argument.text);
    }
    if (base && ts.isArrayLiteralExpression(base) && ts.isNumericLiteral(argument)) {
      return base.elements[Number(argument.text)] ?? null;
    }
  }
  return null;
};

/**
 * 提取静态 key
 * @param expression 表达式
 * @param record 当前文件记录
 * @param index 项目索引
 * @returns 静态 key 列表，无法静态确定时返回 null
 */
export const extractStaticKeys = (
  expression: ts.Expression,
  record: FileRecord,
  index: ProjectIndex,
): string[] | null => {
  const node = unwrapExpression(expression);
  if (isStringLiteralLike(node)) {
    return [node.text];
  }
  if (ts.isConditionalExpression(node)) {
    const whenTrue = extractStaticKeys(node.whenTrue, record, index);
    const whenFalse = extractStaticKeys(node.whenFalse, record, index);
    return whenTrue && whenFalse ? [...whenTrue, ...whenFalse] : null;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = extractStaticKeys(node.left, record, index);
    const right = extractStaticKeys(node.right, record, index);
    if (left?.length === 1 && right?.length === 1) {
      return [`${left[0]}${right[0]}`];
    }
    return null;
  }
  const resolved = resolveConstantExpression(node, record, index, new Set<ts.Node>());
  if (resolved && isStringLiteralLike(unwrapExpression(resolved))) {
    const literal = unwrapExpression(resolved);
    return isStringLiteralLike(literal) ? [literal.text] : null;
  }
  return null;
};

/**
 * 收集常量表达式中的字符串值
 * @param expression 表达式
 * @param record 当前文件记录
 * @param index 项目索引
 * @param seen 已访问节点
 * @returns 字符串值列表
 */
export const collectValueLiterals = (
  expression: ts.Expression,
  record: FileRecord,
  index: ProjectIndex,
  seen: Set<ts.Node>,
): string[] => {
  const node = unwrapExpression(expression);
  if (seen.has(node)) {
    return [];
  }
  seen.add(node);
  if (isStringLiteralLike(node)) {
    return [node.text];
  }
  if (ts.isObjectLiteralExpression(node)) {
    const values: string[] = [];
    for (const property of node.properties) {
      if (ts.isPropertyAssignment(property)) {
        values.push(...collectValueLiterals(property.initializer, record, index, seen));
      } else if (ts.isSpreadAssignment(property)) {
        values.push(...collectValueLiterals(property.expression, record, index, seen));
      }
    }
    return values;
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.flatMap((element) =>
      collectValueLiterals(element as ts.Expression, record, index, seen),
    );
  }
  if (isLocalizedCall(node, record)) {
    const argument = (node as ts.CallExpression).arguments[0];
    return argument ? collectValueLiterals(argument, record, index, seen) : [];
  }
  const resolved = resolveConstantExpression(node, record, index, seen);
  if (resolved && resolved !== node) {
    return collectValueLiterals(resolved, record, index, seen);
  }
  return [];
};

/**
 * 生成去重排序候选 key
 * @param values 原始值
 * @param dictionaryKeys 字典 key 集合
 * @returns 候选 key
 */
const toCandidates = (values: string[], dictionaryKeys: Set<string>): string[] =>
  [...new Set(values.filter((value) => dictionaryKeys.has(value)))].sort();

/**
 * 收集属性名启发式候选
 * @param propertyName 属性名
 * @param index 项目索引
 * @param dictionaryKeys 字典 key 集合
 * @returns 候选 key
 */
const collectPropertyCandidates = (
  propertyName: string,
  index: ProjectIndex,
  dictionaryKeys: Set<string>,
): string[] => toCandidates([...(index.propertyValueIndex.get(propertyName) ?? [])], dictionaryKeys);

/**
 * 分类动态表达式
 * @param expression 表达式
 * @param record 当前文件记录
 * @param index 项目索引
 * @param dictionaryKeys 字典 key 集合
 * @returns 分类结果
 */
export const classifyDynamicExpression = (
  expression: ts.Expression,
  record: FileRecord,
  index: ProjectIndex,
  dictionaryKeys: Set<string>,
): DynamicClassification => {
  const node = unwrapExpression(expression);
  if (ts.isTemplateExpression(node)) {
    return {
      classification: '模板字符串（动态拼接）',
      candidates: [],
      confidence: 'manual',
    };
  }
  if (ts.isElementAccessExpression(node)) {
    const base = resolveConstantExpression(node.expression, record, index, new Set<ts.Node>());
    if (base && (ts.isObjectLiteralExpression(base) || ts.isArrayLiteralExpression(base))) {
      const values = collectValueLiterals(base, record, index, new Set<ts.Node>());
      return {
        classification: '对象索引（可解析常量表）',
        candidates: toCandidates(values, dictionaryKeys),
        confidence: 'strong',
      };
    }
    return {
      classification: '对象索引（基对象不可解析）',
      candidates: [],
      confidence: 'manual',
    };
  }
  if (ts.isPropertyAccessExpression(node)) {
    return {
      classification: '属性访问（弱候选）',
      candidates: collectPropertyCandidates(node.name.text, index, dictionaryKeys),
      confidence: 'weak',
    };
  }
  if (ts.isIdentifier(node)) {
    const resolved = resolveConstantExpression(node, record, index, new Set<ts.Node>());
    if (resolved && (ts.isObjectLiteralExpression(resolved) || ts.isArrayLiteralExpression(resolved))) {
      const values = collectValueLiterals(resolved, record, index, new Set<ts.Node>());
      return {
        classification: '常量表引用（可解析常量表）',
        candidates: toCandidates(values, dictionaryKeys),
        confidence: 'strong',
      };
    }
    return {
      classification: '动态标识符（未识别）',
      candidates: [],
      confidence: 'manual',
    };
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    return {
      classification: '字符串拼接',
      candidates: [],
      confidence: 'manual',
    };
  }
  if (ts.isCallExpression(node)) {
    return {
      classification: '函数返回值',
      candidates: [],
      confidence: 'manual',
    };
  }
  if (ts.isConditionalExpression(node)) {
    return {
      classification: '条件表达式',
      candidates: [],
      confidence: 'manual',
    };
  }
  return {
    classification: `动态表达式（${ts.SyntaxKind[node.kind]}）`,
    candidates: [],
    confidence: 'manual',
  };
};
