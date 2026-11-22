/**
 * apply_patch shell 输入提取单测：heredoc、单双引号与普通命令边界。
 */
import { applyPatchShellInput } from '../applyPatchShellCore';

describe('apply_patch shell 输入提取', () => {
	it('提取带引号 heredoc 的补丁正文', () => {
		const command = "apply_patch <<'EOF'\n*** Begin Patch\n*** End Patch\nEOF";
		expect(applyPatchShellInput(command)).toBe('*** Begin Patch\n*** End Patch');
	});

	it('提取无引号与 <<- heredoc 的补丁正文', () => {
		expect(applyPatchShellInput('apply_patch <<EOF\nbody\nEOF')).toBe('body');
		expect(applyPatchShellInput('apply_patch <<-EOF\n\tbody\n\tEOF')).toBe('\tbody');
	});

	it('提取单引号与双引号包裹的补丁正文', () => {
		expect(applyPatchShellInput("apply_patch '*** Begin Patch'")).toBe('*** Begin Patch');
		expect(applyPatchShellInput('apply_patch "say \\"hi\\""')).toBe('say "hi"');
	});

	it('无补丁正文的 apply_patch 返回 null', () => {
		expect(applyPatchShellInput('apply_patch')).toBeNull();
		expect(applyPatchShellInput('apply_patch --help')).toBeNull();
	});

	it('非 apply_patch 命令返回 undefined', () => {
		expect(applyPatchShellInput('echo apply_patch')).toBeUndefined();
		expect(applyPatchShellInput('git apply a.patch')).toBeUndefined();
	});
});
