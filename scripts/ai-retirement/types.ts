// 模块加载期调用（含声明初始化调用与 IIFE）
export interface LoadTimeCall {
  // 源码行号（1 起始，链式调用取真实 callee 名所在行）
  line: number;
  // 被调用表达式文本
  callee: string;
}

// 真实 I/O / 全局注册副作用
export interface RealSideEffect {
  // 源码行号
  line: number;
  // 副作用类别
  kind: string;
}

// 副作用分类：io 必须为 0，accepted-global 允许存在，review 为未归类待审
export type SideEffectClass = 'io' | 'accepted-global' | 'review';

// 归类后的真实副作用（附加文件、分类与 callee）
export interface ClassifiedSideEffect extends RealSideEffect {
  // 相对仓库根的文件路径
  file: string;
  // 分类结果
  effectClass: SideEffectClass;
  // 同行 callee（无法匹配时为 null）
  callee: string | null;
}

// 单入口副作用分类汇总
export interface SideEffectSummary {
  // I/O 类副作用（验收要求为 0）
  io: ClassifiedSideEffect[];
  // 已接受的全局副作用
  acceptedGlobal: ClassifiedSideEffect[];
  // 未归类副作用（需人工复核）
  review: ClassifiedSideEffect[];
}

// 单入口扫描结果（闭包明细 + 副作用分类）
export interface PanelScanRun {
  // 入口相对仓库根路径
  entry: string;
  // 闭包明细
  details: PanelImportDetail[];
  // 副作用分类汇总
  summary: SideEffectSummary;
}

// 面板依赖条目（对外接口，字段语义固定）
export interface PanelImportEntry {
  // 相对仓库根、正斜杠分隔
  file: string;
  // 解析后的相对 import 目标；外部包保留包名
  imports: string[];
  // 'css-import' | 'top-level-document' | 'top-level-window' | 'top-level-exec'
  sideEffects: string[];
  // 实际被 import 且被调用的 context hook 名（去重）
  contexts: string[];
  // 模块加载期执行的调用（不等于副作用）
  loadTimeCalls: LoadTimeCall[];
  // 其中可判定为真实 I/O 或全局注册的副作用
  realSideEffects: RealSideEffect[];
}

// 带外部包与 CSS 明细的报告条目
export type PanelImportDetail = PanelImportEntry & {
  // 直接导入的外部包名
  externalPackages: string[];
  // CSS 导入位置
  cssImports: { line: number; spec: string }[];
};

// 默认递归文件上限
export const DEFAULT_MAX_FILES = 2000;
