/**
 * apply_patch shell 命令的补丁正文提取。
 *
 * 模型常把补丁写成 shell 调用：`apply_patch <<'EOF' … EOF` 或
 * `apply_patch '<patch>'`。本模块只做字面提取，补丁正文按原样返回，
 * 由调用方决定交给补丁处理器还是宿主 shell 执行。
 */

/** 以 apply_patch 开头的命令 */
const APPLY_PATCH_COMMAND = /^\s*apply_patch(?:\s|$)/;
/** heredoc 形态：apply_patch <<[-]DELIM … DELIM */
const HEREDOC = /^\s*apply_patch\s*<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1[ \t]*\n([\s\S]*?)\n[ \t]*\2[ \t]*\s*$/;
/** 单引号形态 */
const SINGLE_QUOTED = /^\s*apply_patch\s+'([^']*)'\s*$/;
/** 双引号形态 */
const DOUBLE_QUOTED = /^\s*apply_patch\s+"((?:[^"\\]|\\[\s\S])*)"\s*$/;

/**
 * 提取 Codex 风格 apply_patch 调用的补丁正文。
 * @param command 命令文本
 * @returns 补丁正文；命令不是 apply_patch 时为 undefined；是 apply_patch 但无正文时为 null
 */
export function applyPatchShellInput(command: string): string | null | undefined {
	if (!APPLY_PATCH_COMMAND.test(command)) return undefined;
	const heredoc = HEREDOC.exec(command);
	if (heredoc) return heredoc[3] ?? '';
	const single = SINGLE_QUOTED.exec(command);
	if (single) return single[1] ?? '';
	const double = DOUBLE_QUOTED.exec(command);
	if (double) {
		return (double[1] ?? '').replace(/\\([\\"$`\n])/g, (_match, escaped: string) =>
			escaped === '\n' ? '' : escaped,
		);
	}
	return null;
}
