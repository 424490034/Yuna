/**
 * pluginLspTypes — 插件 LSP 声明的配置形态。
 */

/** 插件 LSP server 配置（清单/`.lsp.json` 声明形态） */
export type LspServerConfig = {
  /** 可执行命令（不可含空格，参数放 args） */
  command: string;
  /** 命令参数 */
  args?: string[];
  /** 扩展名 → 语言映射 */
  extensionToLanguage: Record<string, string>;
  /** 传输方式（当前仅 stdio） */
  transport?: 'stdio' | 'socket';
  /** 环境变量（支持 ${VAR} 占位符） */
  env?: Record<string, string>;
  /** 工作区目录：可为绝对路径，或含 ${VAR}，在解析后用于子进程 cwd */
  workspaceFolder?: string;
  /** 相对当前工作区根的路径（对 settings.lsp.servers 的 cwd 的兼容字段） */
  cwdRelative?: string;
  /** workspace/configuration 回包设置（按 section 键） */
  settings?: Record<string, unknown>;
  /** 是否为仅诊断用途的 linter（语义查询仍由主服务器承接） */
  isLinter?: boolean;
  /** 单服务器请求超时（毫秒；缺省取全局 lsp.requestTimeout 设置） */
  requestTimeoutMs?: number;
  /** 项目根标记（标记不存在时不启动该服务器；支持 `*` 通配） */
  rootMarkers?: string[];
  /** 嵌套项目根（内部展开时注入；设置后仅路由该根下的文件） */
  projectRoot?: string;
};

/** 带来源的 LSP server 配置（四层合并输出形态） */
export type ScopedLspServerConfig = LspServerConfig & {
  /** 配置来源层（downloaded 为设置面板按需下载并启用的语言服务器） */
  scope: 'dynamic' | 'downloaded' | 'settings' | 'builtin';
  /** 来源标识（插件名/内置标识/settings.json） */
  source: string;
};
