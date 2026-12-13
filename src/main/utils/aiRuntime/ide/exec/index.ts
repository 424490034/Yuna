/**
 * 宿主 shell 执行能力出口：命令规格、真实进程、URL 改写、补丁提取与派发。
 */
export { applyPatchShellInput } from './applyPatchShellCore';
export { hostCommandUrls, type UrlBacking } from './hostUrlsCore';
export {
	buildShellProcessProcSpec,
	createShellProcess,
	resolveShellProcessInvocation,
	runShellProcess,
	shellProcessSpecFromRunCommand,
} from './shellProcessCore';
export type {
	ShellProcessHandle,
	ShellProcessInvocation,
	ShellProcessOptions,
	ShellProcessResult,
	ShellRunExited,
	ShellRunExitKind,
	ShellRunMovedCwd,
	ShellRunTrace,
} from './shellProcessTypes';
export {
	buildShellRunTrace,
	detectErrexitEnabled,
	parseCwdCommandOperand,
	resolveMovedCwd,
	serializeShellRunTraceForDetails,
	type BuildShellRunTraceInput,
} from './shellRunTraceCore';
export { parseShellProcessArgs, shellProcessArgs, type ShellProcessSpec } from './shellProcessProtocol';
export {
	ShellOutputStream,
	type ShellOutputStreamOptions,
	type ShellOutputStreamStats,
	type ShellStreamChannel,
	type ShellStreamUpdate,
} from './shellStreamCore';
export {
	createShellBuiltinCommandRegistry,
	createShellBuiltinRegistry,
	dispatchBuiltinCommand,
	renderShellBuiltins,
	type BuiltinCommandDispatchOptions,
	type ShellBuiltin,
	type ShellBuiltinCommand,
	type ShellBuiltinCommandRegistry,
	type ShellBuiltinRegistry,
} from './shellBuiltinCore';
export {
	dispatchShellCommand,
	type ShellCommandDispatchOptions,
	type ToolCommandDispatchOptions,
} from './shellCommandCore';
export {
	runCommandBuiltin,
	type RunCommandBuiltinOptions,
	type RunCommandBuiltinResult,
} from './runCommandBuiltinCore';
export { decomposeShellCommandPrograms, type ShellCommandProgram } from './shellCommandSplitCore';
export {
	buildShellCommandTape,
	buildShellJobTapeFields,
	SHELL_COMMAND_SLOW_MS,
	type BuildShellCommandTapeInput,
	type ShellCommandEntry,
	type ShellCommandJobStatus,
	type ShellCommandState,
	type ShellCommandStepKind,
	type ShellCommandTape,
	type ShellJobTapeFields,
	type ShellJobTapeSource,
} from './shellCommandTapeCore';
