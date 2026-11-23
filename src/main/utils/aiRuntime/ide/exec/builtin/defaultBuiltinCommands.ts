/**
 * 默认内建命令清单：常用跨平台 coreutils 子集。
 */
import { catCommand } from './builtinCatCommand';
import type { ShellBuiltinCommand } from './builtinCommandTypes';
import { headCommand } from './builtinHeadCommand';
import { lsCommand } from './builtinLsCommand';
import {
	echoCommand,
	falseCommand,
	pwdCommand,
	sleepCommand,
	trueCommand,
} from './builtinMiscCommands';
import { tailCommand } from './builtinTailCommand';
import { wcCommand } from './builtinWcCommand';
import { whichCommand } from './builtinWhichCommand';

/** 默认内建命令（声明顺序即注册顺序） */
export const DEFAULT_SHELL_BUILTIN_COMMANDS: readonly ShellBuiltinCommand[] = [
	catCommand,
	lsCommand,
	headCommand,
	tailCommand,
	wcCommand,
	whichCommand,
	echoCommand,
	trueCommand,
	falseCommand,
	pwdCommand,
	sleepCommand,
];
