/**
 * 命令通道 URL 文件系统（对外出口）。
 *
 * yuna run_command 对 scheme:// 的读写、glob、重定向、cd、rename/link 与
 * 元数据查询能力：执行前把命令中的 URL 操作数改写为宿主路径，执行后投递
 * out:// 回复并清理临时物化目录。接线方（命令执行链）按 prepareCommand →
 * 真实 shell 执行 → finalize 三步消费；查询与变更 API（stat/readPrefix/
 * resolvePath/resolveCwd/rename/link）可独立消费。
 */
export {
	UrlFsError,
	type PreparedReplySink,
	type PreparedUrlShellCommand,
	type UrlShellApprovalFn,
	type UrlShellApprovalRequest,
	type UrlShellFamily,
	type UrlShellFileStat,
	type UrlShellFinalizeResult,
	type UrlShellFsSessionOptions,
} from './types';

export {
	isUrlShellPath,
	joinUrlShellPath,
	urlShellSchemeOf,
} from './urlShellPathCore';

export {
	applyUrlShellReplacements,
	quoteUrlShellWord,
	tokenizeUrlShellCommand,
	type UrlShellRedirectMode,
	type UrlShellToken,
	type UrlShellTokenKind,
	type UrlShellTokenReplacement,
} from './urlShellTokenizer';

export {
	firstUrlGlobIndex,
	isUrlGlobSegment,
	matchUrlGlobSegments,
	walkHostGlobEntries,
} from './urlShellGlobCore';

export {
	classifyUrlShellError,
	routeUrlShellPath,
	toUrlShellFsError,
	type UrlShellRoute,
} from './urlShellRouteCore';

export {
	readUrlShellPrefix,
	resolveUrlShellCwd,
	resolveUrlShellReadPath,
	statUrlShellPath,
	type UrlShellQueryContext,
} from './urlShellQueryCore';

export {
	assertUrlShellSameScheme,
	linkUrlShellEntry,
	renameUrlShellEntry,
	type UrlShellMutateContext,
	type UrlShellMutateKind,
} from './urlShellMutateCore';

export {
	createOutReplyDeliverer,
	UrlShellReplySinkTable,
	type UrlShellReplyRecord,
} from './urlShellReplySinkCore';

export { IdeUrlShellFsSession } from './urlShellFsCore';
