import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { FileRecord, ImportBinding, ProjectIndex } from './types';
import { getPropertyNameText } from './dictionary';

/** 索引构建参数 */
export interface BuildIndexOptions {
  /** 项目根目录 */
  rootDir: string;
  /** 扫描根目录 */
  scanRoot: string;
  /** 下载中心 i18n 目录 */
  i18nDir: string;
  /** 字典文件绝对路径 */
  dictionaryFilePath: string;
}

/** 创建文件记录参数 */
export interface CreateFileRecordOptions {
  /** 文件绝对路径 */
  filePath: string;
  /** 文件源码 */
  sourceText: string;
  /** 项目根目录 */
  rootDir: string;
  /** 下载中心 i18n 目录 */
  i18nDir: string;
}

/**
 * 判断路径是否位于目录内
 * @param child 子路径
 * @param parent 父路径
 * @returns 是否位于目录内
 */
export const isInsideDirectory = (child: string, parent: string): boolean => {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
};

/**
 * 转为 POSIX 风格相对路径
 * @param rootDir 根目录
 * @param filePath 文件路径
 * @returns 相对路径
 */
export const toRelativePath = (rootDir: string, filePath: string): string =>
  path.relative(rootDir, filePath).split(path.sep).join('/');

/**
 * 判断是否为测试文件
 * @param relativePath 相对路径
 * @returns 是否测试文件
 */
const isTestFile = (relativePath: string): boolean =>
  relativePath.includes('/__tests__/') || /\.(test|spec)\.[cm]?[jt]sx?$/.test(relativePath);

/**
 * 递归列出待扫描源码文件
 * @param directory 目录
 * @returns 排序后的文件列表
 */
const walkSourceFiles = (directory: string): string[] => {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSourceFiles(fullPath));
      continue;
    }
    if (!entry.isFile() || !/\.(ts|tsx)$/.test(entry.name) || entry.name.endsWith('.d.ts')) {
      continue;
    }
    files.push(fullPath);
  }
  return files.sort((left, right) => left.localeCompare(right));
};

/**
 * 解析模块路径为实际文件
 * @param fromFile 当前文件
 * @param specifier 模块说明符
 * @param rootDir 项目根目录
 * @returns 文件绝对路径或 null
 */
const resolveModuleFile = (
  fromFile: string,
  specifier: string,
  rootDir: string,
): string | null => {
  let basePath: string;
  if (specifier.startsWith('.')) {
    basePath = path.resolve(path.dirname(fromFile), specifier);
  } else if (specifier.startsWith('@/')) {
    basePath = path.resolve(rootDir, 'src/renderer/src', specifier.slice(2));
  } else {
    return null;
  }
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    `${basePath}.jsx`,
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
};

/**
 * 读取导入绑定
 * @param sourceFile 源文件
 * @param filePath 文件路径
 * @param rootDir 项目根目录
 * @returns 导入绑定
 */
const collectImports = (
  sourceFile: ts.SourceFile,
  filePath: string,
  rootDir: string,
): Map<string, ImportBinding> => {
  const imports = new Map<string, ImportBinding>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const sourcePath = resolveModuleFile(filePath, statement.moduleSpecifier.text, rootDir);
    const importClause = statement.importClause;
    if (!sourcePath || !importClause || !importClause.namedBindings) {
      continue;
    }
    const namedBindings = importClause.namedBindings;
    if (ts.isNamespaceImport(namedBindings)) {
      imports.set(namedBindings.name.text, {
        localName: namedBindings.name.text,
        sourcePath,
        importedName: '*',
        isNamespace: true,
      });
      continue;
    }
    for (const element of namedBindings.elements) {
      const importedName = (element.propertyName ?? element.name).text;
      imports.set(element.name.text, {
        localName: element.name.text,
        sourcePath,
        importedName,
        isNamespace: false,
      });
    }
  }
  return imports;
};

/**
 * 判断变量语句是否导出
 * @param declaration 变量声明
 * @returns 是否导出
 */
const isExportedDeclaration = (declaration: ts.VariableDeclaration): boolean => {
  const statement = declaration.parent?.parent;
  if (!statement || !ts.isVariableStatement(statement)) {
    return false;
  }
  return (
    statement.modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    ) ?? false
  );
};

/**
 * 创建单文件索引
 * @param options 创建参数
 * @returns 文件记录
 */
export const createFileRecord = (options: CreateFileRecordOptions): FileRecord => {
  const { filePath, sourceText, rootDir, i18nDir } = options;
  const relativePath = toRelativePath(rootDir, filePath);
  const scriptKind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );
  const imports = collectImports(sourceFile, filePath, rootDir);
  const tAliases = new Set<string>();
  const localizedAliases = new Set<string>();
  const useI18nAliases = new Set<string>();
  const namespaceAliases = new Set<string>();
  const localConstants = new Map<string, ts.Expression>();
  const exportedConstants = new Map<string, ts.Expression>();
  const propertyValues = new Map<string, Set<string>>();
  const stringLiterals = new Set<string>();

  for (const binding of imports.values()) {
    if (!isInsideDirectory(binding.sourcePath, i18nDir)) {
      continue;
    }
    if (binding.isNamespace) {
      namespaceAliases.add(binding.localName);
    } else if (binding.importedName === 't') {
      tAliases.add(binding.localName);
    } else if (binding.importedName === 'localized') {
      localizedAliases.add(binding.localName);
    } else if (binding.importedName === 'useI18n') {
      useI18nAliases.add(binding.localName);
    }
  }

  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) {
      if (ts.isIdentifier(node.name) && node.initializer) {
        if (!localConstants.has(node.name.text)) {
          localConstants.set(node.name.text, node.initializer);
        }
        if (isExportedDeclaration(node) && !exportedConstants.has(node.name.text)) {
          exportedConstants.set(node.name.text, node.initializer);
        }
      }
      if (
        ts.isObjectBindingPattern(node.name) &&
        node.initializer &&
        ts.isCallExpression(node.initializer) &&
        ts.isIdentifier(node.initializer.expression) &&
        useI18nAliases.has(node.initializer.expression.text)
      ) {
        for (const element of node.name.elements) {
          const propertyName = element.propertyName;
          const importedName = propertyName
            ? getPropertyNameText(propertyName as ts.PropertyName)
            : ts.isIdentifier(element.name)
              ? element.name.text
              : null;
          if (importedName === 't' && ts.isIdentifier(element.name)) {
            tAliases.add(element.name.text);
          }
        }
      }
    }
    if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property)) {
          continue;
        }
        const propertyName = getPropertyNameText(property.name);
        if (propertyName === null) {
          continue;
        }
        const initializer = property.initializer;
        if (ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer)) {
          const values = propertyValues.get(propertyName) ?? new Set<string>();
          values.add(initializer.text);
          propertyValues.set(propertyName, values);
        }
      }
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      stringLiterals.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  return {
    filePath,
    relativePath,
    sourceFile,
    isTest: isTestFile(relativePath),
    isImplementation: isInsideDirectory(filePath, i18nDir) && !isTestFile(relativePath),
    imports,
    tAliases,
    localizedAliases,
    useI18nAliases,
    namespaceAliases,
    localConstants,
    exportedConstants,
    propertyValues,
    stringLiterals,
  };
};

/**
 * 根据文件记录创建项目索引
 * @param records 文件记录
 * @returns 项目索引
 */
export const createProjectIndex = (records: FileRecord[]): ProjectIndex => {
  const files = new Map<string, FileRecord>();
  const propertyValueIndex = new Map<string, Set<string>>();
  const orderedFiles = [...records].sort((left, right) =>
    left.relativePath.localeCompare(right.relativePath),
  );
  for (const record of orderedFiles) {
    files.set(record.filePath, record);
    for (const [propertyName, values] of record.propertyValues) {
      const aggregate = propertyValueIndex.get(propertyName) ?? new Set<string>();
      for (const value of values) {
        aggregate.add(value);
      }
      propertyValueIndex.set(propertyName, aggregate);
    }
  }
  return { files, orderedFiles, propertyValueIndex };
};

/**
 * 构建项目文件索引
 * @param options 构建参数
 * @returns 项目索引
 */
export const buildProjectIndex = (options: BuildIndexOptions): ProjectIndex => {
  const { rootDir, scanRoot, i18nDir, dictionaryFilePath } = options;
  const records = walkSourceFiles(scanRoot)
    .filter((filePath) => path.resolve(filePath) !== path.resolve(dictionaryFilePath))
    .map((filePath) =>
      createFileRecord({
        filePath,
        sourceText: fs.readFileSync(filePath, 'utf8'),
        rootDir,
        i18nDir,
      }),
    );
  return createProjectIndex(records);
};
