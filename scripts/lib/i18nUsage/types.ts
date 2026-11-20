import type ts from 'typescript';

/** 字典解析结果 */
export interface DictionaryParseResult {
  /** 字典 key 列表 */
  keys: string[];
  /** 重复 key 列表 */
  duplicates: string[];
}

/** 模块导入绑定记录 */
export interface ImportBinding {
  /** 本地标识符 */
  localName: string;
  /** 目标文件绝对路径 */
  sourcePath: string;
  /** 导入的导出名 */
  importedName: string;
  /** 是否为命名空间导入 */
  isNamespace: boolean;
}

/** 单个源码文件索引 */
export interface FileRecord {
  /** 文件绝对路径 */
  filePath: string;
  /** 文件相对项目根路径 */
  relativePath: string;
  /** TypeScript 源文件 */
  sourceFile: ts.SourceFile;
  /** 是否为测试文件 */
  isTest: boolean;
  /** 是否为 i18n 实现文件 */
  isImplementation: boolean;
  /** 导入绑定 */
  imports: Map<string, ImportBinding>;
  /** t 函数本地别名 */
  tAliases: Set<string>;
  /** localized 函数本地别名 */
  localizedAliases: Set<string>;
  /** useI18n 本地别名 */
  useI18nAliases: Set<string>;
  /** i18n 命名空间本地别名 */
  namespaceAliases: Set<string>;
  /** 本地常量初始化表达式 */
  localConstants: Map<string, ts.Expression>;
  /** 导出常量初始化表达式 */
  exportedConstants: Map<string, ts.Expression>;
  /** 对象字面量属性字符串值索引 */
  propertyValues: Map<string, Set<string>>;
  /** 源码中的字符串字面量集合 */
  stringLiterals: Set<string>;
}

/** 项目文件索引 */
export interface ProjectIndex {
  /** 按绝对路径索引的文件记录 */
  files: Map<string, FileRecord>;
  /** 稳定排序后的文件记录 */
  orderedFiles: FileRecord[];
  /** 全项目对象属性字符串值索引 */
  propertyValueIndex: Map<string, Set<string>>;
}

/** 源码位置 */
export interface SourcePosition {
  /** 文件相对路径 */
  file: string;
  /** 行号（从 1 开始） */
  line: number;
  /** 列号（从 1 开始） */
  column: number;
}

/** 静态 key 使用记录 */
export interface StaticUsage extends SourcePosition {
  /** 调用 API */
  api: 't' | 'localized';
  /** 使用的 key */
  key: string;
  /** 是否来自测试文件 */
  isTest: boolean;
}

/** 动态 key 使用记录 */
export interface DynamicUsage extends SourcePosition {
  /** 调用 API */
  api: 't' | 'localized';
  /** 原始表达式 */
  expression: string;
  /** 分类说明 */
  classification: string;
  /** 候选 key */
  candidates: string[];
  /** 证据强度 */
  confidence: 'strong' | 'weak' | 'manual';
}

/** 未登记到字典的字面量 */
export interface UnregisteredLiteral extends SourcePosition {
  /** 调用 API */
  api: 't' | 'localized';
  /** 未登记字面量 */
  value: string;
  /** 是否来自测试文件 */
  isTest: boolean;
}

/** 使用率分析结果 */
export interface UsageAnalysis {
  /** 字典 key 列表 */
  dictionaryKeys: string[];
  /** 重复 key 列表 */
  duplicateKeys: string[];
  /** 静态使用记录 */
  staticUsages: StaticUsage[];
  /** 补充登记的外部常量使用记录 */
  registeredUsages: StaticUsage[];
  /** 动态使用记录 */
  dynamicUsages: DynamicUsage[];
  /** 未登记字面量 */
  unregisteredLiterals: UnregisteredLiteral[];
  /** 源码字符串字面量证据 */
  sourceLiterals: Set<string>;
  /** 生产文件数量 */
  fileCount: number;
  /** 测试文件数量 */
  testFileCount: number;
  /** t/localized 调用点数量 */
  apiCallCount: number;
}
