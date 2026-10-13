/**
 * shellIntegrationOsc：shell integration OSC 适配器（上游 ShellIntegrationAddon 1:1）。
 * 注册 633/133/1337/7/9 五路 OSC handler，切分序列并路由到能力入口；
 * 维护 status（Off/FinalTerm/VSCode）与 seenSequences（含 onDidChangeSeenSequences 事件），
 * 只做「取序列 → 切分 → 还原 → 路由 + 状态」，不含命令生命周期业务状态。
 */

import type { Terminal } from '@xterm/xterm';
import type { IDisposable } from './localEmitter';
import { Emitter } from './localEmitter';
import {
	derivePromptTerminator,
	deserializeOsc633Message,
	parseKeyValueAssignment,
	parseMarkSequence,
	removeAnsiEscapeCodesFromPrompt,
	sanitizeCwd,
	splitOsc633,
	stripSgrFromPrompt,
	ITermOscPt,
	ShellIntegrationOscProp,
	ShellIntegrationOscPt,
	ShellIntegrationOscPs,
} from './shellIntegrationOscCodec';

/** shell integration 状态（上游 ShellIntegrationStatus 1:1） */
export const enum ShellIntegrationStatus {
	/** 未激活 */
	Off = 0,
	/** 仅 FinalTerm 序列（133） */
	FinalTerm = 1,
	/** VS Code 序列（633） */
	VSCode = 2,
}

/** 序列路由目标：与能力本体的序列驱动入口一一对应 */
export interface OscSink {
	/** 提示符起始（A） */
	promptStart(): void;
	/** 命令起始（B；ignoreCommandLine = 133 路径命令行不可信） */
	commandStart(options?: { ignoreCommandLine?: boolean }): void;
	/** 命令执行（C） */
	commandExecuted(): void;
	/** 命令结束（D；exitCode 缺省表示未执行命令） */
	commandFinished(exitCode?: number): void;
	/** 命令行原文上报（E；trusted = nonce 匹配） */
	commandLine(cmd: string, trusted: boolean): void;
	/** 续行起始（F） */
	continuationStart(): void;
	/** 续行结束（G） */
	continuationEnd(): void;
	/** 右提示符起始（H） */
	rightPromptStart(): void;
	/** 右提示符结束（I） */
	rightPromptEnd(): void;
	/** cwd 上报（P;Cwd= / OSC 7 / OSC 9;9 / iTerm CurrentDir；trusted = nonce 或显式可信） */
	setCwd(cwd: string, trusted: boolean): void;
	/** 续行提示符上报（P;ContinuationPrompt=） */
	continuationPrompt(value: string): void;
	/** 提示符类型上报（P;PromptType=） */
	promptType(value: string): void;
	/** 提示符原文上报（P;Prompt=；lastLine 为清洗后的最后一行） */
	promptTerminator(value: string, lastLine: string): void;
	/** 是否 Windows pty（P;IsWindows=） */
	isWindowsPty(value: boolean): void;
	/** 是否富命令检测（P;HasRichCommandDetection=） */
	hasRichCommandDetection(value: boolean): void;
	/** 任务终端标记（P;Task=） */
	task(): void;
	/** 环境整包上报（EnvJson） */
	envJson(env: Record<string, string | undefined>, trusted: boolean): void;
	/** 环境单项收集开始（EnvSingleStart） */
	envSingleStart(clear: boolean, trusted: boolean): void;
	/** 环境单项删除（EnvSingleDelete） */
	envSingleDelete(key: string, value: string, trusted: boolean): void;
	/** 环境单项写入（EnvSingleEntry） */
	envSingleEntry(key: string, value: string, trusted: boolean): void;
	/** 环境单项收集结束（EnvSingleEnd） */
	envSingleEnd(trusted: boolean): void;
	/** 缓冲区标记（633;SetMark / 1337;SetMark） */
	addMark(options?: { id?: string; hidden?: boolean }): void;
}

/** 适配器句柄：状态/已见序列读取 + 事件 + 释放（上游 ShellIntegrationAddon 表面 1:1） */
export interface ShellIntegrationOscHandle extends IDisposable {
	/** 当前状态（Off / FinalTerm / VSCode） */
	readonly status: ShellIntegrationStatus;
	/** 已见序列集合 */
	readonly seenSequences: ReadonlySet<string>;
	/** 状态变化事件 */
	readonly onDidChangeStatus: (listener: (status: ShellIntegrationStatus) => void) => IDisposable;
	/** 已见序列变化事件 */
	readonly onDidChangeSeenSequences: (listener: (sequences: ReadonlySet<string>) => void) => IDisposable;
}

/**
 * 挂载 shell integration OSC 适配器（上游 ShellIntegrationAddon.activate 1:1）。
 * 返回可释放句柄；未识别的子序列返回 false 交回 xterm 默认处理。
 */
export function attachShellIntegrationOsc(
	term: Terminal,
	sink: OscSink,
	nonce: string,
	platform: string,
): ShellIntegrationOscHandle {
	/** 已见序列集合（上游 _seenSequences） */
	const seenSequences = new Set<string>();
	/** 当前状态（上游 _status；FinalTerm 首条到达即提升，VSCode 到达即覆盖） */
	let status: ShellIntegrationStatus = ShellIntegrationStatus.Off;
	/** 状态变化事件 */
	const onDidChangeStatus = new Emitter<ShellIntegrationStatus>();
	/** 已见序列变化事件 */
	const onDidChangeSeenSequences = new Emitter<ReadonlySet<string>>();

	/** 记录已见序列（去重后发事件） */
	const markSequenceSeen = (sequence: string): void => {
		if (!seenSequences.has(sequence)) {
			seenSequences.add(sequence);
			onDidChangeSeenSequences.fire(seenSequences);
		}
	};

	/** FinalTerm（133）外层包装：未提升时置 FinalTerm 并发状态事件 */
	const handleFinalTermSequence = (data: string): boolean => {
		const didHandle = doHandleFinalTermSequence(data);
		if (status === ShellIntegrationStatus.Off) {
			status = ShellIntegrationStatus.FinalTerm;
			onDidChangeStatus.fire(status);
		}
		return didHandle;
	};

	/** FinalTerm 分支：A/B/C/D 直连能力（B 忽略命令行） */
	const doHandleFinalTermSequence = (data: string): boolean => {
		const { command, args } = splitOsc633(data);
		markSequenceSeen(command);
		switch (command) {
			case ShellIntegrationOscPt.PromptStart:
				sink.promptStart();
				return true;
			case ShellIntegrationOscPt.CommandStart:
				// info 133 的 B 不带命令行上报且不可信（如 p10k instant prompt）
				sink.commandStart({ ignoreCommandLine: true });
				return true;
			case ShellIntegrationOscPt.CommandExecuted:
				sink.commandExecuted();
				return true;
			case ShellIntegrationOscPt.CommandFinished: {
				// info 上游语义：args.length === 1 时解析退出码，否则 undefined
				const exitCode = args.length === 1 ? parseInt(args[0] ?? '') : undefined;
				sink.commandFinished(exitCode);
				return true;
			}
			default:
				return false;
		}
	};

	/** VS Code（633）分支：全部子序列路由（上游 _doHandleVSCodeSequence 1:1） */
	const doHandleVSCodeSequence = (data: string): boolean => {
		const { command, args } = splitOsc633(data);
		markSequenceSeen(command);
		switch (command) {
			case ShellIntegrationOscPt.PromptStart:
				sink.promptStart();
				return true;
			case ShellIntegrationOscPt.CommandStart:
				sink.commandStart();
				return true;
			case ShellIntegrationOscPt.CommandExecuted:
				sink.commandExecuted();
				return true;
			case ShellIntegrationOscPt.CommandFinished: {
				// info 上游语义：args[0] 存在即解析（空串 NaN 由调用方视同 undefined）
				const arg0 = args[0];
				const exitCode = arg0 !== undefined ? parseInt(arg0) : undefined;
				sink.commandFinished(exitCode);
				return true;
			}
			case ShellIntegrationOscPt.CommandLine: {
				const arg0 = args[0];
				const arg1 = args[1];
				const cmdLine = arg0 !== undefined ? deserializeOsc633Message(arg0) : '';
				sink.commandLine(cmdLine, arg1 === nonce);
				return true;
			}
			case ShellIntegrationOscPt.ContinuationStart:
				sink.continuationStart();
				return true;
			case ShellIntegrationOscPt.ContinuationEnd:
				sink.continuationEnd();
				return true;
			case ShellIntegrationOscPt.RightPromptStart:
				sink.rightPromptStart();
				return true;
			case ShellIntegrationOscPt.RightPromptEnd:
				sink.rightPromptEnd();
				return true;
			case ShellIntegrationOscPt.EnvJson: {
				const arg0 = args[0];
				const arg1 = args[1];
				if (arg0 !== undefined) {
					try {
						// info 环境以 633 转义规则编码的 JSON 上报
						const env = JSON.parse(deserializeOsc633Message(arg0)) as Record<string, string | undefined>;
						sink.envJson(env, arg1 === nonce);
					} catch {
						// info JSON 非法时静默忽略（上游 warn 的等价）
					}
				}
				return true;
			}
			case ShellIntegrationOscPt.EnvSingleStart:
				sink.envSingleStart(args[0] === '1', args[1] === nonce);
				return true;
			case ShellIntegrationOscPt.EnvSingleDelete: {
				const arg0 = args[0];
				const arg1 = args[1];
				const arg2 = args[2];
				if (arg0 !== undefined && arg1 !== undefined) {
					sink.envSingleDelete(arg0, deserializeOsc633Message(arg1), arg2 === nonce);
				}
				return true;
			}
			case ShellIntegrationOscPt.EnvSingleEntry: {
				const arg0 = args[0];
				const arg1 = args[1];
				const arg2 = args[2];
				if (arg0 !== undefined && arg1 !== undefined) {
					sink.envSingleEntry(arg0, deserializeOsc633Message(arg1), arg2 === nonce);
				}
				return true;
			}
			case ShellIntegrationOscPt.EnvSingleEnd:
				sink.envSingleEnd(args[0] === nonce);
				return true;
			case ShellIntegrationOscPt.Property: {
				const arg0 = args[0];
				const deserialized = arg0 !== undefined ? deserializeOsc633Message(arg0) : '';
				const { key, value } = parseKeyValueAssignment(deserialized);
				if (value === undefined) {
					return true;
				}
				switch (key) {
					case ShellIntegrationOscProp.ContinuationPrompt:
						sink.continuationPrompt(removeAnsiEscapeCodesFromPrompt(value));
						return true;
					case ShellIntegrationOscProp.Cwd: {
						// info nonce 位在 args[1]；不匹配视为不可信（防终端输出注入伪造）
						const cwdNonce = args[1];
						updateCwd(value, cwdNonce !== undefined && cwdNonce === nonce);
						return true;
					}
					case ShellIntegrationOscProp.IsWindows:
						sink.isWindowsPty(value === 'True');
						return true;
					case ShellIntegrationOscProp.HasRichCommandDetection:
						sink.hasRichCommandDetection(value === 'True');
						return true;
					case ShellIntegrationOscProp.Prompt: {
						// info 先剥 SGR 颜色转义，再按上游规则推导终结符（单字符行整行 / 末空格起子串）
						const sanitizedValue = stripSgrFromPrompt(value);
						const lastPromptLine = sanitizedValue.substring(sanitizedValue.lastIndexOf('\n') + 1);
						const terminator = derivePromptTerminator(sanitizedValue);
						if (terminator) {
							sink.promptTerminator(terminator, lastPromptLine);
						}
						return true;
					}
					case ShellIntegrationOscProp.PromptType:
						sink.promptType(value);
						return true;
					case ShellIntegrationOscProp.Task:
						sink.task();
						return true;
					default:
						// info 未知属性吞掉不透传（已识别为 633;P 序列）
						return true;
				}
			}
			case ShellIntegrationOscPt.SetMark:
				sink.addMark(parseMarkSequence(args));
				return true;
			default:
				return false;
		}
	};

	/** 633 外层包装：状态提升为 VSCode 并发事件 */
	const handleVSCodeSequence = (data: string): boolean => {
		const didHandle = doHandleVSCodeSequence(data);
		if (status !== ShellIntegrationStatus.VSCode) {
			status = ShellIntegrationStatus.VSCode;
			onDidChangeStatus.fire(status);
		}
		return didHandle;
	};

	/** iTerm（1337）分支：SetMark + CurrentDir（不可信） */
	const doHandleITermSequence = (data: string): boolean => {
		const { command } = splitOsc633(data);
		markSequenceSeen(`${ShellIntegrationOscPs.ITerm};${command}`);
		switch (command) {
			case ITermOscPt.SetMark:
				sink.addMark();
				return true;
			default: {
				// info iTerm 不解释反斜杠/十六进制转义，直接做 K=V 解析
				const { key, value } = parseKeyValueAssignment(command);
				if (value === undefined) {
					return true;
				}
				if (key === ITermOscPt.CurrentDir) {
					// info iTerm 协议无 nonce，cwd 一律不可信；统一走 updateCwd 做 sanitize
					updateCwd(value, false);
					return true;
				}
				return false;
			}
		}
	};

	/** OSC 7 分支：`scheme://cwd`（不可信） */
	const doHandleSetCwd = (data: string): boolean => {
		const { command } = splitOsc633(data);
		markSequenceSeen(`${ShellIntegrationOscPs.SetCwd};${command}`);
		if (/^file:\/\/.*\//.test(command)) {
			// info OSC 7 仅接受 file:// 协议
			const path = command.substring('file://'.length);
			const queryIndex = path.indexOf('?');
			// info 剥掉 query/hash 后取路径部分（上游经 URI.parse().path）
			const clean = queryIndex >= 0 ? path.substring(0, queryIndex) : path;
			if (clean.length > 0) {
				// info 上游语义：统一走 updateCwd 做 sanitize（不可信）
				updateCwd(decodeURI(clean), false);
			}
			return true;
		}
		return false;
	};

	/** OSC 9;9 分支：ConEmu Windows 友好 cwd（不可信） */
	const doHandleSetWindowsFriendlyCwd = (data: string): boolean => {
		const { command, args } = splitOsc633(data);
		markSequenceSeen(`${ShellIntegrationOscPs.SetWindowsFriendlyCwd};${command}`);
		if (command === '9') {
			if (args.length) {
				// info 上游语义：统一走 updateCwd 做 sanitize（不可信）
				updateCwd(args[0] ?? '', false);
			}
			return true;
		}
		return false;
	};

	/** cwd 组合更新：sanitize → commandDetection.setCwd（上游 _updateCwd 1:1） */
	const updateCwd = (value: string, isTrusted: boolean = true): void => {
		const sanitized = sanitizeCwd(value, platform);
		sink.setCwd(sanitized, isTrusted);
	};

	/**
	 * OSC handler 异常隔离：xterm 的 parser 不捕获 handler 抛错，
	 * 单条序列处理异常会中断整条 write 管线，终端将不再输出（表现为白屏）。
	 * 隔离后仅记录异常并交回 xterm 默认处理，避免一条坏序列毁掉整个终端。
	 */
	const guardOscHandler =
		(name: string, handler: (data: string) => boolean): ((data: string) => boolean) =>
		(data: string): boolean => {
			try {
				return handler(data);
			} catch (error) {
				// error 序列异常与终端输出解耦，仅记录不中断
				console.error(`[shell-integration-osc] ${name} 序列处理异常，已隔离：`, error);
				return false;
			}
		};

	/** 633 路注册（常驻，随返回句柄释放） */
	const vscodeHandler = term.parser.registerOscHandler(
		ShellIntegrationOscPs.VSCode,
		guardOscHandler('633', (data) => handleVSCodeSequence(data)),
	);
	/** 1337 路注册（常驻） */
	const itermHandler = term.parser.registerOscHandler(
		ShellIntegrationOscPs.ITerm,
		guardOscHandler('1337', (data) => doHandleITermSequence(data)),
	);
	/** 7 路注册（常驻） */
	const setCwdHandler = term.parser.registerOscHandler(
		ShellIntegrationOscPs.SetCwd,
		guardOscHandler('7', (data) => doHandleSetCwd(data)),
	);
	/** 9 路注册（常驻） */
	const windowsFriendlyCwdHandler = term.parser.registerOscHandler(
		ShellIntegrationOscPs.SetWindowsFriendlyCwd,
		guardOscHandler('9', (data) => doHandleSetWindowsFriendlyCwd(data)),
	);
	/** 133 路注册（上游 _commonProtocolDisposables：dispose 时移除） */
	const finalTermHandler = term.parser.registerOscHandler(
		ShellIntegrationOscPs.FinalTerm,
		guardOscHandler('133', (data) => handleFinalTermSequence(data)),
	);

	return {
		/** 当前状态 */
		get status(): ShellIntegrationStatus {
			return status;
		},
		/** 已见序列集合 */
		get seenSequences(): ReadonlySet<string> {
			return seenSequences;
		},
		/** 状态变化事件 */
		get onDidChangeStatus() {
			return onDidChangeStatus.event;
		},
		/** 已见序列变化事件 */
		get onDidChangeSeenSequences() {
			return onDidChangeSeenSequences.event;
		},
		dispose(): void {
			vscodeHandler.dispose();
			itermHandler.dispose();
			setCwdHandler.dispose();
			windowsFriendlyCwdHandler.dispose();
			finalTermHandler.dispose();
			onDidChangeStatus.dispose();
			onDidChangeSeenSequences.dispose();
		},
	};
}
