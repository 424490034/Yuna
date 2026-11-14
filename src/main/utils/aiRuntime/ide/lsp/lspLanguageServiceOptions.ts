/**
 * lspLanguageServiceOptions — 服务构造与热重载选项。
 */
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import type { LspSessionStarter } from './lspSessionTypes';

/** 服务构造参数 */
export interface LspLanguageServiceOptions {
	/** 解析某工作区生效的 server 配置（异步，可含磁盘读取） */
	resolveServers: (workspaceRoot: string) => Promise<Record<string, ScopedLspServerConfig>>;
	/** 会话构造器（缺省走真实 JSON-RPC 客户端；单测注入替身） */
	createSession?: LspSessionStarter;
}

/** 热重载选项 */
export interface LspReloadOptions {
	/** 仅重载指定根（缺省为全部已初始化根） */
	workspaceRoot?: string;
	/** 强制重启（配置未变也执行） */
	force?: boolean;
}
