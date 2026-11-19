/**
 * @jest-environment node
 */
// info E12 扩展包验收：真实技能安装、真实市场安装/升级/禁用、真实 Hook 子进程阻断
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installSkillPackage } from '../skills/skillPackageImport';
import { createToolHookRuntime, type WrappableTool } from '../hooks/toolHooksCore';
import { readWorkspaceHooksConfig } from '../hooks/hooksService';
import {
	configurePluginInstallProviders,
	installMarketplacePlugin,
	setInstalledPluginEnabled,
} from '../plugins/pluginInstall';
import { loadKnownMarketplaces } from '../plugins/marketplaceStore';

// info 真实市场夹具：用内存市场表替换持久层，安装/升级/禁用仍走生产流程
jest.mock('../plugins/marketplaceStore', () => ({
	loadKnownMarketplaces: jest.fn(() => ({})),
}));

/** 市场表替身 */
const loadKnownMarketplacesMock = loadKnownMarketplaces as jest.MockedFunction<
	typeof loadKnownMarketplaces
>;

/** 写一个技能包目录（SKILL.md frontmatter + 正文） */
function writeSkillPackage(root: string, slug: string, body: string): string {
	const dir = path.join(root, slug);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(
		path.join(dir, 'SKILL.md'),
		`---\nname: ${slug}\ndescription: e12\n---\n${body}`,
		'utf-8',
	);
	return dir;
}

/** 写市场清单与插件源目录（source 相对市场内容根） */
function writeMarketplace(root: string, version: string, extraFiles: Record<string, string> = {}): void {
	const pluginDir = path.join(root, 'plugins', 'demo-plugin');
	fs.mkdirSync(pluginDir, { recursive: true });
	fs.writeFileSync(
		path.join(root, 'marketplace.json'),
		JSON.stringify(
			{
				name: 'e12-market',
				plugins: [{ name: 'demo-plugin', version, source: './plugins/demo-plugin' }],
			},
			null,
			2,
		),
		'utf-8',
	);
	fs.writeFileSync(
		path.join(pluginDir, 'plugin.json'),
		JSON.stringify({ name: 'demo-plugin', version, description: 'e12 fixture' }, null, 2),
		'utf-8',
	);
	for (const [name, content] of Object.entries(extraFiles)) {
		fs.writeFileSync(path.join(pluginDir, name), content, 'utf-8');
	}
}

describe('E12 技能安装/升级验收', () => {
	/** 临时工作区 */
	let workspaceRoot = '';
	/** 临时包根 */
	let packageRoot = '';

	beforeEach(() => {
		workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'e12-skill-ws-'));
		packageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'e12-skill-pkg-'));
	});

	afterEach(() => {
		fs.rmSync(workspaceRoot, { recursive: true, force: true });
		fs.rmSync(packageRoot, { recursive: true, force: true });
	});

	it('安装后落盘，覆盖安装升级为最新内容', async () => {
		const v1 = writeSkillPackage(path.join(packageRoot, 'v1'), 'demo-skill', '版本一');
		const first = await installSkillPackage({
			source: 'directory',
			path: path.dirname(v1),
			scope: 'workspace',
			workspaceRoot,
			skills: [{ slug: 'demo-skill', relPath: 'demo-skill' }],
			overwrite: false,
		});
		expect(first.ok).toBe(true);
		expect(first.installed).toContain('demo-skill');

		const installedFile = path.join(workspaceRoot, '.yuna', 'skills', 'demo-skill', 'SKILL.md');
		expect(fs.readFileSync(installedFile, 'utf-8')).toContain('版本一');

		const v2 = writeSkillPackage(path.join(packageRoot, 'v2'), 'demo-skill', '版本二');
		const upgraded = await installSkillPackage({
			source: 'directory',
			path: path.dirname(v2),
			scope: 'workspace',
			workspaceRoot,
			skills: [{ slug: 'demo-skill', relPath: 'demo-skill' }],
			overwrite: true,
		});
		expect(upgraded.ok).toBe(true);
		expect(fs.readFileSync(installedFile, 'utf-8')).toContain('版本二');
	});
});

describe('E12 插件市场安装/升级/禁用验收', () => {
	/** 临时根目录 */
	let root = '';
	/** 用户插件根 */
	let userRoot = '';
	/** 工作区根 */
	let workspaceRoot = '';
	/** 市场根目录 */
	let marketplaceRoot = '';

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'e12-market-'));
		userRoot = path.join(root, 'user-plugins');
		workspaceRoot = path.join(root, 'workspace');
		marketplaceRoot = path.join(root, 'marketplace');
		fs.mkdirSync(userRoot, { recursive: true });
		fs.mkdirSync(workspaceRoot, { recursive: true });
		writeMarketplace(marketplaceRoot, '1.0.0', { 'legacy.txt': '旧版本文件' });
		const manifestPath = path.join(marketplaceRoot, 'marketplace.json');
		loadKnownMarketplacesMock.mockReturnValue({
			'e12-market': {
				name: 'e12-market',
				source: { kind: 'directory', path: marketplaceRoot, raw: marketplaceRoot },
				installLocation: marketplaceRoot,
				manifestPath,
				lastSyncedAt: new Date(0).toISOString(),
				addedAt: 0,
			},
		});
		configurePluginInstallProviders({
			getUserRoot: () => userRoot,
			getProjectRoot: async () => null,
		});
	});

	afterEach(() => {
		loadKnownMarketplacesMock.mockReset();
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('走市场清单真实安装，升级原子替换遗留文件，禁用状态跨升级保留', async () => {
		const installed = await installMarketplacePlugin({
			marketplaceName: 'e12-market',
			pluginName: 'demo-plugin',
			scope: 'user',
			workspaceRoot,
			allowUntrusted: true,
		});
		expect(installed.disabled).toBe(false);
		expect(fs.readFileSync(path.join(installed.installDir, 'plugin.json'), 'utf-8')).toContain(
			'1.0.0',
		);
		expect(fs.existsSync(path.join(installed.installDir, 'legacy.txt'))).toBe(true);

		await setInstalledPluginEnabled(installed.installDir, false, workspaceRoot);
		expect(
			JSON.parse(
				fs.readFileSync(path.join(installed.installDir, '.yuna-plugin.json'), 'utf-8'),
			),
		).toMatchObject({ disabled: true });

		fs.rmSync(path.join(marketplaceRoot, 'plugins', 'demo-plugin'), { recursive: true, force: true });
		writeMarketplace(marketplaceRoot, '2.0.0');
		const upgraded = await installMarketplacePlugin({
			marketplaceName: 'e12-market',
			pluginName: 'demo-plugin',
			scope: 'user',
			workspaceRoot,
			allowUntrusted: true,
		});
		expect(upgraded.disabled).toBe(true);
		expect(fs.readFileSync(path.join(upgraded.installDir, 'plugin.json'), 'utf-8')).toContain(
			'2.0.0',
		);
		expect(fs.existsSync(path.join(upgraded.installDir, 'legacy.txt'))).toBe(false);

		await setInstalledPluginEnabled(upgraded.installDir, true, workspaceRoot);
		expect(
			JSON.parse(
				fs.readFileSync(path.join(upgraded.installDir, '.yuna-plugin.json'), 'utf-8'),
			),
		).toMatchObject({ disabled: false });
	});
});

describe('E12 钩子真实子进程阻断验收', () => {
	/** 临时工作区 */
	let workspaceRoot = '';
	/** 钩子脚本路径 */
	let scriptPath = '';

	beforeEach(() => {
		workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'e12-hook-ws-'));
		fs.mkdirSync(path.join(workspaceRoot, '.yuna'), { recursive: true });
		// info 脚本放在带空格的目录，验证 Windows 下带引号命令的真实子进程解析
		const scriptDir = path.join(workspaceRoot, 'scripts dir');
		fs.mkdirSync(scriptDir, { recursive: true });
		scriptPath = path.join(scriptDir, 'block-write.mjs');
		fs.writeFileSync(
			scriptPath,
			[
				"const chunks = [];",
				"process.stdin.on('data', (chunk) => chunks.push(chunk));",
				"process.stdin.on('end', () => {",
				"  const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');",
				"  process.stdout.write(JSON.stringify({ block: payload.toolName === 'write', reason: '禁止写入' }));",
				"});",
				'',
			].join('\n'),
			'utf-8',
		);
		const command = `"${process.execPath}" "${scriptPath}"`;
		fs.writeFileSync(
			path.join(workspaceRoot, '.yuna', 'hooks.json'),
			JSON.stringify(
				{
					version: 1,
					hooks: [
						{
							name: 'block-write',
							kind: 'pre-tool',
							matcher: 'write',
							command,
							timeoutMs: 20_000,
							enabled: true,
						},
					],
				},
				null,
				2,
			),
			'utf-8',
		);
	});

	afterEach(() => {
		fs.rmSync(workspaceRoot, { recursive: true, force: true });
	});

	it('前置钩子由真实子进程执行，阻断时工具不执行且错误带原因', async () => {
		const config = await readWorkspaceHooksConfig(workspaceRoot);
		expect(config.exists).toBe(true);
		const runtime = createToolHookRuntime({
			config: config.config,
			workspaceRoot,
			sessionId: 'session-e12',
			ensureApproved: async () => true,
		});
		expect(runtime).not.toBeNull();
		const execute = jest.fn(async () => ({ content: 'written' }));
		const tools = runtime!.wrap({ write: { execute } as WrappableTool });
		const wrapped = tools.write as WrappableTool;
		await expect(wrapped.execute?.({ path: 'a.ts' })).rejects.toThrow(/禁止写入/);
		expect(execute).not.toHaveBeenCalled();
	}, 30_000);
});
