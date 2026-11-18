/**
 * 清理修复循环 AG1/AG2 契约类型
 * 诊断基础结构以本目录 types.ts 为收敛基准；本文件只补检查器发现与解析层的专属类型。
 */
export type { CleanseDiagnostic } from './types';

/** 支持的解析格式：新增语言只加枚举、解析函数与表条目，不改管线 */
export type CleanseParserKind =
  | 'rust'
  | 'rust-test'
  | 'go'
  | 'golangci'
  | 'ruff'
  | 'pytest'
  | 'mypy'
  | 'tsc'
  | 'eslint'
  | 'stylelint'
  | 'kotlin'
  | 'gradle'
  | 'javac'
  | 'dotnet'
  | 'clang-tidy'
  | 'generic';

/** 检查器进程输出（送入解析器的原始素材） */
export interface CleanseParserInput {
  /** 检查器显示名，回填到诊断 checker 字段 */
  checker: string;
  /** 项目根目录（绝对路径），用于文件路径归一化 */
  projectCwd: string;
  /** 检查器实际工作目录（绝对路径），用于相对文件解析 */
  checkerCwd: string;
  /** 标准输出全文 */
  stdout: string;
  /** 标准错误全文 */
  stderr: string;
}

/** 解析器中间态诊断字段（尚未归一化） */
export interface RawDiagnostic {
  /** 原始文件路径（相对或绝对） */
  file?: string;
  /** 原始行号 */
  line?: number;
  /** 原始列号 */
  column?: number;
  /** 规则/代码 */
  rule?: string;
  /** 原始严重级别（字符串或数字） */
  severity?: string | number;
  /** 原始消息 */
  message?: string;
}

/** 二进制探测注入契约：名称列表 → 名称到可执行路径（缺失为 undefined）的映射 */
export type CleanseProbe = (names: readonly string[]) => Promise<ReadonlyMap<string, string | undefined>>;

/** 检查器表条目：一门语言的一个检查器（数据驱动，新增语言只加表） */
export interface CleanseCheckerEntry {
  /** 家族前缀（用于发现结果 id，如 rust/go/python/jsts/css/jvm） */
  family: string;
  /** 条目短名（如 clippy、ruff） */
  id: string;
  /** 展示名 */
  label: string;
  /** 语言显示名 */
  language: string;
  /** 配置通道：标记文件名（basename 精确匹配）清单 */
  markerFiles?: string[];
  /** 配置通道：标记文件相对路径正则（形态复杂的配置名） */
  markerPattern?: string;
  /** 源码扩展名门控：项目内无此类文件则整条跳过 */
  sourceExtensions?: string[];
  /**
   * 需要把源码文件追加到命令参数的扩展名（如 javac 逐文件编译）；
   * 与 sourceExtensions 分离，避免把所有检查器都变成逐文件命令。
   */
  sourceArgsExtensions?: string[];
  /** 二进制通道：按序探测的可执行名 */
  binaries: string[];
  /** 包装器文件：优先于二进制探测（按序命中，如 gradlew/gradlew.bat） */
  wrapperFiles?: string[];
  /** 发现/诊断命令参数（二进制名之后的部分） */
  args: string[];
  /** 验证命令参数（修复后重跑用；缺省复用 args） */
  verifyArgs?: string[];
  /** 输出解析格式 */
  parser: CleanseParserKind;
  /** 测试套件检查器：默认不参与常规清理，需显式开启 includeTests */
  testsOnly?: boolean;
}

/** 发现结果：项目内可实际执行的检查器 */
export interface DiscoveredChecker {
  /** 全局唯一 id：family:id:root */
  id: string;
  /** 展示名 */
  label: string;
  /** 语言显示名 */
  language: string;
  /** 检查器工作目录（相对项目根，'.' 表示根） */
  root: string;
  /** 选中的可执行路径 */
  binary: string;
  /** 命中探测的全部候选二进制名 */
  binaries: string[];
  /** 发现/诊断命令参数 */
  args: string[];
  /** 验证命令参数 */
  verifyArgs: string[];
  /** 输出解析格式 */
  parser: CleanseParserKind;
  /** 展示用命令行形态 */
  command: string;
}

/** 发现选项：注入探测函数便于单测替换 fake */
export interface CleanseDiscoveryOptions {
  /** 二进制探测函数；缺省用 where/which 真实探测 */
  probeBinaries?: CleanseProbe;
  /** 同时纳入测试套件检查器（缺省不纳��，避免清理时跑全量测试） */
  includeTests?: boolean;
}

/** 缺失/跳过检查器记录（清单通道：明确提示不可用检查器与原因） */
export interface CleanseSkippedChecker {
  /** 展示名（含命中根目录） */
  label: string;
  /** 语言显示名 */
  language: string;
  /** 跳过原因（可执行缺失等） */
  reason: string;
}

/** 检查器发现结果（检出清单 + 缺失清单双通道） */
export interface CleanseDiscoveryResult {
  /** 可实际执行的检查器 */
  checkers: DiscoveredChecker[];
  /** 因可执行缺失跳过的检查器（明确提示，不静默丢弃） */
  skipped: CleanseSkippedChecker[];
}
