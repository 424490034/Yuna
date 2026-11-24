/**
 * lspLanguageServiceOptions — 服务构造与热重载选项。
 */
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import type { LspSessionDaemon } from './lspSessionDaemon';
import type { LspSessionStarter } from './lspSessionTypes';

/** 拉取诊断策略 */
export interface LspPullPolicy {
	/** 单次拉取超时（毫秒） */
	timeoutMs?: number;
	/** 首次失败后的重试次数 */
	retries?: number;
	/** 重试间隔（毫秒） */
	delayMs?: number;
	/** 等待实现（测试注入零延迟） */
	sleep?: (ms: number) => Promise<void>;
}

/** 服务构造参数 */
export interface LspLanguageServiceOptions {
	/** 解析某工作区生效的 server 配置（异步，可含磁盘读取） */
	resolveServers: (workspaceRoot: string) => Promise<Record<string, ScopedLspServerConfig>>;
	/** 会话构造器（缺省走真实 JSON-RPC 客户端；单测注入替身） */
	createSession?: LspSessionStarter;
	/** 进程级会话守护器（缺省按本服务创建；测试可注入可控时钟/巡检） */
	sessionDaemon?: LspSessionDaemon;
	/** 空闲会话保留阈值（毫秒，缺省 10 分钟） */
	idleSessionTtlMs?: number;
	/** 空闲心跳间隔（毫秒，缺省按 TTL 推导；0 关闭心跳） */
	keepAliveIntervalMs?: number;
	/** 语言服务器子进程空闲回收阈值（毫秒，缺省由 TTL 推导） */
	serverIdleTimeoutMs?: number;
	/** 拉取诊断策略（缺省 3 秒超时、1 次重试） */
	pull?: LspPullPolicy;
	/** 文档空闲关闭与磁盘对账巡检间隔（毫秒，缺省 60 秒；0 关闭周期巡检） */
	documentMaintenanceIntervalMs?: number;
}

/** 热重载选项 */
export interface LspReloadOptions {
	/** 仅重载指定根（缺省为全部已初始化根） */
	workspaceRoot?: string;
	/** 强制重启（配置未变也执行） */
	force?: boolean;
}
