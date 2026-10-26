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
