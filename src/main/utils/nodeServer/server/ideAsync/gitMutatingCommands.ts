/** git 写命令判定：执行后可能需要失效仓库探测缓存（状态已变化）。 */

/** 可能改变仓库状态的 git 子命令 */
const MUTATING_GIT_COMMANDS: ReadonlySet<string> = new Set<string>([
	'add',
	'am',
	'apply',
	'branch',
	'checkout',
	'cherry-pick',
	'clean',
	'clone',
	'commit',
	'fetch',
	'gc',
	'init',
	'merge',
	'mv',
	'pull',
	'push',
	'rebase',
	'reset',
	'restore',
	'revert',
	'rm',
	'stash',
	'submodule',
	'switch',
	'tag',
	'update-ref',
	'worktree',
]);

/**
 * 判断本次 git 调用是否可能改变仓库状态。
 * @param args git 参数（首个元素为子命令）
 * @returns 是否写命令
 */
export function isMutatingGitCommand(args: readonly string[]): boolean {
	const sub = args[0];
	return typeof sub === 'string' && MUTATING_GIT_COMMANDS.has(sub);
}
