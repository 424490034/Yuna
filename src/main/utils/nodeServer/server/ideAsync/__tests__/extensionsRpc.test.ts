/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

// info 处理器依赖 electron 与窗口推送模块（后者会连带加载主进程入口），测试只替换这两处
let mockUserDataDir = '';

jest.mock('electron', () => ({
	app: {
		getPath: () => mockUserDataDir,
		setPath: jest.fn(),
		getAppPath: () => '/tmp',
		isPackaged: false,
		on: jest.fn(),
		whenReady: () => Promise.resolve(),
	},
	dialog: { showOpenDialog: jest.fn() },
	BrowserWindow: class {},
	ipcMain: { handle: jest.fn(), on: jest.fn() },
	shell: { openExternal: jest.fn() },
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
	broadcastToYunaWindows: jest.fn(),
	getYunaWindowById: jest.fn(() => null),
	getYunaChildWindow: jest.fn(() => null),
}));

import handler from '../extensionsRpc';
import type { ExtensionsRpcReq } from '../extensionsRpcCore';
import { EXTENSIONS_CHANGED_CHANNEL, EXTENSIONS_SETTINGS_CHANGED_CHANNEL } from '../extensionsRpc';

/** 取窗口推送替身 */
function broadcastMock(): jest.Mock {
	return (jest.requireMock('../../../../routerWin/ide/yunaAppWindow') as { broadcastToYunaWindows: jest.Mock })
		.broadcastToYunaWindows;
}

/** 以 nodeServer 请求形状调用处理器 */
async function callHandler(req: ExtensionsRpcReq) {
	return handler({ requestBody: { body: req } } as never);
}

/** 构造合法 .vsix（zip）缓冲区 */
async function buildVsix(): Promise<Buffer> {
	const zip = new JSZip();
	zip.file(
		'extension/package.json',
		JSON.stringify({ name: 'demo-ext', publisher: 'demo', version: '1.2.3', main: './out/extension.js' })
	);
	zip.file('extension/out/extension.js', 'exports.activate = () => {};');
	return zip.generateAsync({ type: 'nodebuffer' });
}

/** 路径是否存在 */
async function exists(target: string): Promise<boolean> {
	try {
		await fsp.access(target);
		return true;
	} catch {
		return false;
	}
}

describe('extensionsRpc 处理器', () => {
	let workDir = '';
	let vsixPath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-rpc-'));
		mockUserDataDir = workDir;
		vsixPath = path.join(workDir, 'demo.demo-ext-1.2.3.vsix');
		await fsp.writeFile(vsixPath, await buildVsix());
		broadcastMock().mockClear();
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('本地 .vsix 安装经处理器落位到 userData/extensions 并广播变更', async () => {
		const resp = await callHandler({ action: 'extensions:installFromVsix', payload: { path: vsixPath } });

		expect(resp.ok).toBe(true);
		const installed = resp.installed as { id: string; version: string; dir: string };
		expect(installed.id).toBe('demo.demo-ext');
		expect(installed.version).toBe('1.2.3');
		expect(installed.dir).toBe(path.join(workDir, 'extensions', 'demo.demo-ext', '1.2.3'));
		await expect(exists(path.join(installed.dir, 'package.json'))).resolves.toBe(true);
		expect(broadcastMock()).toHaveBeenCalledWith(EXTENSIONS_CHANGED_CHANNEL, { installed: resp.installed });
	});

	it('本地 .vsix 结构非法时返回失败原因且不广播变更', async () => {
		const brokenPath = path.join(workDir, 'broken.vsix');
		const zip = new JSZip();
		zip.file('package.json', '{"name":"x"}');
		await fsp.writeFile(brokenPath, await zip.generateAsync({ type: 'nodebuffer' }));

		const resp = await callHandler({ action: 'extensions:installFromVsix', payload: { path: brokenPath } });

		expect(resp.ok).toBe(false);
		expect(resp.error).toMatch(/顶层缺少 extension\/package\.json/);
		expect(broadcastMock()).not.toHaveBeenCalled();
		expect(await fsp.readdir(path.join(workDir, 'extensions'))).toEqual([]);
	});

	it('文件选择在拿不到窗口句柄时返回 window-not-found', async () => {
		const resp = await callHandler({ action: 'extensions:pickVsixFile', yunaWinId: 'win-1' });
		expect(resp).toEqual({ ok: false, error: 'window-not-found' });
	});

	it('列表返回真实注册表条目（安装 → 列表 → 卸载 → 列表）', async () => {
		await callHandler({ action: 'extensions:installFromVsix', payload: { path: vsixPath } });

		const afterInstall = await callHandler({ action: 'extensions:list' });
		expect(afterInstall.ok).toBe(true);
		expect((afterInstall.items as Array<{ id: string; source: string; status: string }>)).toMatchObject([
			{ id: 'demo.demo-ext', source: 'vsix', status: 'installed' },
		]);

		const uninstallResp = await callHandler({ action: 'extensions:uninstall', payload: { id: 'demo.demo-ext' } });
		expect(uninstallResp).toEqual({ ok: true, id: 'demo.demo-ext' });
		expect(broadcastMock()).toHaveBeenCalledWith(EXTENSIONS_CHANGED_CHANNEL, { uninstalled: 'demo.demo-ext' });
		await expect(exists(path.join(workDir, 'extensions', 'demo.demo-ext'))).resolves.toBe(false);

		const afterUninstall = await callHandler({ action: 'extensions:list' });
		expect(afterUninstall.items).toEqual([]);
	});

	it('禁用后条目状态为 disabled 且安装目录保留，重新启用恢复 installed', async () => {
		const installed = await callHandler({ action: 'extensions:installFromVsix', payload: { path: vsixPath } });
		const dir = (installed.installed as { dir: string }).dir;

		const disabled = await callHandler({
			action: 'extensions:setEnabled',
			payload: { id: 'demo.demo-ext', enabled: false },
		});
		expect(disabled).toMatchObject({ ok: true, entry: { enabled: false, status: 'disabled' } });
		await expect(exists(path.join(dir, 'package.json'))).resolves.toBe(true);

		const enabled = await callHandler({
			action: 'extensions:setEnabled',
			payload: { id: 'demo.demo-ext', enabled: true },
		});
		expect(enabled).toMatchObject({ ok: true, entry: { enabled: true, status: 'installed' } });
	});

	it('卸载越界 id 被拒绝且扩展目录完好', async () => {
		await callHandler({ action: 'extensions:installFromVsix', payload: { path: vsixPath } });

		const resp = await callHandler({ action: 'extensions:uninstall', payload: { id: '../escape' } });

		expect(resp.ok).toBe(false);
		expect(resp.error).toMatch(/非法的扩展标识/);
		await expect(exists(path.join(workDir, 'extensions', 'demo.demo-ext', '1.2.3'))).resolves.toBe(true);
	});

	it('市场安装缺版本号时直接拒绝（不触网）', async () => {
		const resp = await callHandler({ action: 'extensions:install', payload: { id: 'demo.demo-ext' } });
		expect(resp).toEqual({ ok: false, error: 'invalid-id-or-version' });
	});

	it('扩展宿主设置写入成功后广播完整生效值，供编辑器窗口热更新', async () => {
		const resp = await callHandler({
			action: 'extensions:setHostSettings',
			payload: { activateOnStartup: true },
		});

		expect(resp.ok).toBe(true);
		expect(resp.settings).toMatchObject({ enabled: true, activateOnStartup: true });
		expect(broadcastMock()).toHaveBeenCalledWith(EXTENSIONS_SETTINGS_CHANGED_CHANNEL, {
			scope: 'host',
			settings: resp.settings,
		});
	});

	it('批量扩展配置写入成功后广播完整快照，其他扩展配置不丢失', async () => {
		await callHandler({
			action: 'extensions:setConfigurationValues',
			payload: { extensionId: 'other.ext', values: { 'other.keep': true } },
		});
		broadcastMock().mockClear();

		const resp = await callHandler({
			action: 'extensions:setConfigurationValues',
			payload: {
				extensionId: 'demo.demo-ext',
				values: { 'demo.flag': true, 'demo.obj': { a: 1 } },
			},
		});

		expect(resp.ok).toBe(true);
		expect(broadcastMock()).toHaveBeenCalledWith(EXTENSIONS_SETTINGS_CHANGED_CHANNEL, {
			scope: 'configuration',
			values: {
				'other.ext': { 'other.keep': true },
				'demo.demo-ext': { 'demo.flag': true, 'demo.obj': { a: 1 } },
			},
		});
	});

	it('批量扩展配置非法时返回失败且不广播', async () => {
		const empty = await callHandler({
			action: 'extensions:setConfigurationValues',
			payload: { extensionId: 'demo.demo-ext', values: {} },
		});
		expect(empty.ok).toBe(false);
		broadcastMock().mockClear();
		const rejected = await callHandler({
			action: 'extensions:setConfigurationValues',
			payload: { extensionId: 'demo.demo-ext', values: [] },
		});
		expect(rejected.ok).toBe(false);
		expect(broadcastMock()).not.toHaveBeenCalled();
	});

	it('未知动作返回 invalid-action', async () => {
		await expect(callHandler({ action: 'extensions:unknown' })).resolves.toEqual({
			ok: false,
			error: 'invalid-action',
		});
	});
});
