/**
 * index — 统一守护进程的稳定导出。
 *
 * P8-05（MCP host）、P8-06（dsm）与 P8-07（Browser Relay）从这里取
 * 客户端、模块契约与单位类型，不直接依赖内部实现文件。
 */

export {
	compareDaemonBuilds,
	DAEMON_PROTOCOL_VERSION,
	DAEMON_WORKER_ARG,
	defaultProcPolicy,
	GLOBAL_SCOPE,
	isSettledState,
	isTerminalState,
	parseDaemonBuild,
	projectScope,
	scopeKey,
} from './protocol';
export type {
	DaemonClient,
	DaemonCompletionEvent,
	DaemonEvent,
	DaemonHello,
	DaemonLogs,
	DaemonNotifyEvent,
	DaemonOp,
	DaemonResult,
	DaemonResults,
	DaemonSignal,
	DaemonState,
	DaemonTunnel,
	DaemonUnitEvent,
	DaemonWelcome,
	OpenRequest,
	OpenResult,
	ProcSpec,
	UnitPolicy,
	UnitRef,
	UnitScope,
	UnitSnapshot,
} from './protocol';
export type {
	DaemonModule,
	ModuleClient,
	ModuleContext,
	ModuleExit,
	ModuleOpen,
	ModuleTunnel,
	ModuleUnit,
} from './module';
export {
	createModuleLog,
	createModuleLogger,
	MODULE_LOG_DEFAULT_ENTRIES,
	MODULE_LOG_DEFAULT_MESSAGE_CHARS,
	MODULE_LOG_DEFAULT_TOTAL_CHARS,
	redactModuleLogMessage,
} from './moduleLogCore';
export type {
	ModuleLog,
	ModuleLogEntry,
	ModuleLogLevel,
	ModuleLogger,
	ModuleLogOptions,
	ModuleLogQuery,
} from './moduleLogCore';
export { createUnifiedDaemonClient } from './client';
export type { UnifiedDaemonClientOptions } from './client';
export { createDaemonSupervisor, shutdownDaemon } from './supervisor';
export type { DaemonSupervisor, DaemonSupervisorOptions } from './supervisor';
export { DAEMON_MODULES } from './modules';
