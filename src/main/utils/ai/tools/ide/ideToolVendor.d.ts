// info 工具引擎包 pi-coding-agent 最小运行时契约声明（仅供 IDE 工具 worker 使用）
// info 完整类型以该引擎包为准（npm 发布 TS 源码）；此处仅覆盖 worker 实际调用面，
// info 避免主 package.json 引入该引擎依赖树（worker 依赖由 bundle 脚本独立安装）

declare module '@oh-my-pi/pi-coding-agent' {
  /** IDE 工具执行结果（POC 实测统一形态） */
  export interface IdeToolVendorToolResult {
    content: { type: string; text?: string }[];
    details?: unknown;
    isError?: boolean;
  }

  /** IDE 工具实例（description/parameters 为函数 getter，非 enumerable） */
  export interface IdeToolVendorTool {
    readonly name: string;
    readonly description: string;
    readonly parameters: unknown;
    execute(
      toolCallId: string,
      params: unknown,
      signal?: AbortSignal,
      onUpdate?: (partial: unknown) => void,
      context?: unknown,
    ): Promise<IdeToolVendorToolResult>;
  }

  /** IDE ToolSession 最小构造面（照官方 legacy-pi-coding-agent-shim 形态 + 模型分档挂点） */
  export interface IdeToolVendorToolSession {
    cwd: string;
    hasUI: boolean;
    getSessionFile(): null;
    getSessionSpawns(): null;
    settings: unknown;
    /** 活跃模型名（IDE resolveEditMode/classifyModel 按此自动分档，如 deepseek→replace 回落） */
    getActiveModelString?(): string | undefined;
    /** 活跃模型提示（描述密度 editPromptVariant；未提供时 IDE 回退 full 描述） */
    getActiveModel?(): { editPromptVariant?: 'full' | 'compact' } | undefined;
  }

  /** 内置工具工厂表（官方注释明确支持外部直调 BUILTIN_TOOLS.read(session)） */
  export const BUILTIN_TOOLS: Record<string, (session: IdeToolVendorToolSession) => IdeToolVendorTool | null | Promise<IdeToolVendorTool | null>>;

  /** 隐藏工具工厂表（think 等不在 BUILTIN_TOOLS 中，worker 回退取用） */
  export const HIDDEN_TOOLS: Record<string, (session: IdeToolVendorToolSession) => IdeToolVendorTool | null | Promise<IdeToolVendorTool | null>>;

  /** IDE Settings；isolated() 返回与宿主配置隔离的设置实例 */
  export const Settings: { isolated(): unknown };

  /** IDE 版本号（pi-utils re-export） */
  export const VERSION: string;
}

declare module '@oh-my-pi/pi-ai' {
  /**
   * 把 IDE 工具参数（ArkType 可调用校验器）转为 JSON wire schema（与 LLM 请求同源）
   */
  export function toolWireSchema(tool: { parameters: unknown }): Record<string, unknown>;
}

// info Bun 全局最小面（worker 仅在捆绑 Bun 下运行，Node 侧禁止 import 此文件）
declare const Bun: {
  version: string;
  env: Record<string, string | undefined>;
  stdin: { stream(): AsyncIterable<Uint8Array> };
};
