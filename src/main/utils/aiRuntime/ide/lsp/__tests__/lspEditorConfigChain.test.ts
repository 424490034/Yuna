/**
 * lspFormatOptions 单测：嵌套 editorconfig 链的向上合并。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveFormattingOptions } from '../lspFormatOptions';

/** 写入指定目录的 .editorconfig */
async function writeEditorConfig(dir: string, text: string): Promise<void> {
	await fs.mkdir(dir, { recursive: true });
	await fs.writeFile(path.join(dir, '.editorconfig'), text, 'utf8');
}

describe('resolveFormattingOptions editorconfig 链', () => {
	/** 每个用例独立的临时根目录 */
	let root = '';

	beforeEach(async () => {
		root = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-indent-'));
	});

	afterEach(async () => {
		await fs.rm(root, { recursive: true, force: true });
	});

	it('子级 indent_style=tab 继承父级 indent_size=2', async () => {
		await writeEditorConfig(root, ['root = true', '[*]', 'indent_size = 2'].join('\n'));
		const child = path.join(root, 'packages', 'app');
		await writeEditorConfig(child, ['[*.ts]', 'indent_style = tab'].join('\n'));
		const file = path.join(child, 'src', 'main.ts');

		await expect(resolveFormattingOptions(file)).resolves.toEqual({ tabSize: 2, insertSpaces: false });
	});

	it('子级 tab_width 覆盖父级缩进宽度', async () => {
		await writeEditorConfig(root, ['root = true', '[*]', 'indent_size = 4'].join('\n'));
		const child = path.join(root, 'app');
		await writeEditorConfig(child, ['[*.ts]', 'indent_style = tab', 'tab_width = 2'].join('\n'));

		await expect(resolveFormattingOptions(path.join(child, 'main.ts'))).resolves.toEqual({
			tabSize: 2,
			insertSpaces: false,
		});
	});

	it('就近配置覆盖父级同名项', async () => {
		await writeEditorConfig(root, ['root = true', '[*]', 'indent_style = space', 'indent_size = 4'].join('\n'));
		const child = path.join(root, 'app');
		await writeEditorConfig(child, ['[*.ts]', 'indent_size = 2'].join('\n'));

		await expect(resolveFormattingOptions(path.join(child, 'main.ts'))).resolves.toEqual({
			tabSize: 2,
			insertSpaces: true,
		});
	});

	it('root=true 终止继续向上合并', async () => {
		await writeEditorConfig(path.dirname(root), ['root = true', '[*]', 'indent_size = 8'].join('\n'));
		await writeEditorConfig(root, ['root = true', '[*]', 'indent_style = space'].join('\n'));
		const child = path.join(root, 'app');
		await writeEditorConfig(child, ['[*.ts]', 'indent_size = 2'].join('\n'));

		await expect(resolveFormattingOptions(path.join(child, 'main.ts'))).resolves.toEqual({
			tabSize: 2,
			insertSpaces: true,
		});
	});
});
