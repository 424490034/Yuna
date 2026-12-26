/**
 * @jest-environment jsdom
 */
/** 官方 UI 客户端子包经 ctx.plugin(Service 子类) 自注册服务的实激活回归。 */
import fs from 'node:fs';
import path from 'node:path';
import { activateDshClientModule, resetDshClientActivationsForTest } from '../dshClientActivator';
import {
	clearPluginClientCache,
	configurePluginClientModuleEvaluator,
	configurePluginClientSourceFetcher,
} from '../../pluginClientLoader';
import { registerDshPlaceholderModules, resetDshModulesForTest } from '../dshModuleRegistry';
import { createDshPluginContext } from '../dshContextShim';
import {
	bindDshConfigFormsShell,
	getDshConfigFormsService,
	resetDshConfigFormsForTest,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshConfigFormsBridge';

/** 包名 → url 映射 */
const packageByUrl = new Map<string, string>();

/** 读取包清单 dsh.client 声明 */
function readDeclaration(packageName: string): { inject?: string[]; external?: string[] } {
	const file = path.join(process.cwd(), 'node_modules', ...packageName.split('/'), 'package.json');
	const pkg = JSON.parse(fs.readFileSync(file, 'utf8')) as { dsh?: { client?: { inject?: string[]; external?: string[] } } };
	return pkg.dsh?.client ?? {};
}

/** 读取包客户端源码 */
function readSource(packageName: string): string {
	const file = path.join(process.cwd(), 'node_modules', ...packageName.split('/'), 'lib', 'client.js');
	return fs.readFileSync(file, 'utf8');
}

/** 激活一个官方客户端包并返回是否成功 */
async function activateOfficialPackage(packageName: string): Promise<{ ok: boolean; error?: string }> {
	const url = `http://127.0.0.1:7100/${packageName}/client.js`;
	packageByUrl.set(url, packageName);
	const declaration = readDeclaration(packageName);
	registerDshPlaceholderModules(
		[...(declaration.inject ?? []), ...(declaration.external ?? [])],
		`bundle:${packageName}`,
	);
	return activateDshClientModule(`bundle:${packageName}`, url);
}

beforeEach(() => {
	packageByUrl.clear();
	resetDshClientActivationsForTest();
	resetDshModulesForTest();
	clearPluginClientCache();
	resetDshConfigFormsForTest();
	const shell = {
		invoke: jest.fn(async () => ({ ok: false, error: { code: 'gateway/not-found', message: 'test remote unavailable' } })),
	};
	(window as unknown as { yunaShell?: unknown }).yunaShell = shell;
	bindDshConfigFormsShell(shell as never);
	configurePluginClientSourceFetcher(async (url) => {
		const packageName = packageByUrl.get(url);
		if (!packageName) throw new Error(`unknown bundle url: ${url}`);
		return readSource(packageName);
	});
	configurePluginClientModuleEvaluator(async (source: string) => {
		new Function(source)();
		return {};
	});
});

it('model-selection 经 ctx.plugin(Service 子类) 提供 modelDirectories', async () => {
	const result = await activateOfficialPackage('@deepseek-ai/dsh-client-ui-model-selection');
	expect(result.ok).toBe(true);
	const probe = createDshPluginContext('probe:model-selection');
	const ctx = probe.ctx as unknown as { get: (name: string) => unknown };
	expect(ctx.get('modelDirectories')).toBeDefined();
});

it('plugin-manager 提供 pluginSections 注册表服务', async () => {
	const result = await activateOfficialPackage('@deepseek-ai/dsh-client-ui-plugin-manager');
	expect(result.ok).toBe(true);
	const probe = createDshPluginContext('probe:plugin-manager');
	const ctx = probe.ctx as unknown as { get: (name: string) => unknown };
	expect(ctx.get('pluginSections')).toBeDefined();
});

it('ctx.get 兼容官方冒号形态的 uiSession:sessionStatus 服务键', () => {
	const probe = createDshPluginContext('probe:ui-session-colon');
	const ctx = probe.ctx as unknown as { get: (name: string) => unknown };
	expect(ctx.get('uiSession:sessionStatus')).toBeDefined();
	expect(ctx.get('uiSession:sessionStatus')).toBe(ctx.get('uiSession.sessionStatus'));
});

it('configForms 暴露官方 developerTools.enabled 快照存储（默认关闭、只读）', () => {
	const configForms = getDshConfigFormsService();
	const enabled = configForms.developerTools.enabled;
	expect(enabled.getSnapshot()).toBe(false);
	const unsubscribe = enabled.subscribe(() => undefined);
	expect(typeof unsubscribe).toBe('function');
	unsubscribe();
});
