/**
 * @jest-environment jsdom
 */
/**
 * 官方客户端 bundle 卸载/重载用例：经插件激活器完成 激活 → 反激活 → 再次激活，
 * 校验槽位收集与模块图缓存无残留、不重复。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  activatePluginClientSlots,
  deactivatePluginClientSlots,
  resetPluginClientSlotActivationsForTest,
} from '../../pluginSlotActivator';
import {
  clearPluginClientCache,
  configurePluginClientModuleEvaluator,
  configurePluginClientSourceFetcher,
} from '../../pluginClientLoader';
import { resetDshModulesForTest, listDshPluginModuleIds } from '../dshModuleRegistry';
import { bindDshConfigFormsShell, resetDshConfigFormsForTest } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshConfigFormsBridge';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { sessionPanelActivityHub } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSessionPanelActivityHub';

/** 待验证卸载/重载的官方客户端包 */
const PACKAGES: readonly string[] = [
  '@deepseek-ai/dsh-client-ui-action-cards',
  '@deepseek-ai/dsh-client-ui-plugin-manager',
  '@deepseek-ai/dsh-timeline',
];

/** url → 包名 */
const packageByUrl = new Map<string, string>();
/** 需在 afterEach 反激活的插件 id */
const activated: string[] = [];

/** 读取真实客户端 bundle 源码 */
function readClientSource(packageName: string): string {
  return fs.readFileSync(
    path.join(process.cwd(), 'node_modules', ...packageName.split('/'), 'lib', 'client.js'),
    'utf8',
  );
}

/** 读取包的 dsh.client 声明 */
function readClientDeclaration(packageName: string): { inject?: string[]; external?: string[] } {
  const file = path.join(process.cwd(), 'node_modules', ...packageName.split('/'), 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8')) as { dsh?: { client?: { inject?: string[]; external?: string[] } } };
  return pkg.dsh?.client ?? {};
}

/** 受控求值器：直接执行 bundle 源码 */
async function evalSource(source: string): Promise<Record<string, unknown>> {
  new Function(source)();
  return {};
}

/** 最小宿主 shell（remote 调用不可用即可） */
function createFakeShell(): NonNullable<Window['yunaShell']> {
  const invoke = jest.fn(async (channel: string): Promise<unknown> => {
    if (channel === 'cordis:remoteCall') {
      return { ok: false, error: { code: 'gateway/not-found', message: 'test remote unavailable' } };
    }
    return { ok: false, error: 'unhandled-channel' };
  });
  return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

beforeEach(() => {
  packageByUrl.clear();
  activated.length = 0;
  resetPluginClientSlotActivationsForTest();
  resetDshModulesForTest();
  clearPluginClientCache();
  resetDshConfigFormsForTest();
  sessionPanelActivityHub.dispose();
  const shell = createFakeShell();
  (window as unknown as { yunaShell?: unknown }).yunaShell = shell;
  bindDshConfigFormsShell(shell);
  configurePluginClientSourceFetcher(async (url) => {
    const packageName = packageByUrl.get(url);
    if (!packageName) throw new Error(`unknown bundle url: ${url}`);
    return readClientSource(packageName);
  });
  configurePluginClientModuleEvaluator(evalSource);
});

afterEach(() => {
  for (const pluginId of activated) deactivatePluginClientSlots(pluginId);
  configurePluginClientSourceFetcher(null);
  configurePluginClientModuleEvaluator(null);
  clearPluginClientCache();
  resetDshModulesForTest();
  resetPluginClientSlotActivationsForTest();
  resetDshConfigFormsForTest();
  sessionPanelActivityHub.dispose();
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
});

describe('官方客户端 bundle 卸载与重载', () => {
  it.each(PACKAGES)('%s 激活 → 反激活 → 再次激活保持幂等', async (packageName) => {
    const url = 'http://127.0.0.1:7200/client.js';
    packageByUrl.set(url, packageName);
    const declaration = readClientDeclaration(packageName);
    const descriptor = {
      pluginId: `bundle:${packageName}`,
      packageName,
      entryUrl: url,
      inject: declaration.inject ?? [],
      external: declaration.external ?? [],
    };
    activated.push(descriptor.pluginId);

    const first = await activatePluginClientSlots(descriptor);
    expect(first.ok).toBe(true);
    const firstSlots = [...first.registeredSlots].sort();
    const firstModules = [...listDshPluginModuleIds()];
    expect(firstModules.length).toBeGreaterThan(0);

    expect(deactivatePluginClientSlots(descriptor.pluginId)).toBe(true);
    expect([...listDshPluginModuleIds()]).toEqual([]);
    for (const slotId of first.registeredSlots) {
      expect(pluginSlotRegistry.list(slotId).filter(entry => entry.pluginId === descriptor.pluginId)).toEqual([]);
    }

    const second = await activatePluginClientSlots(descriptor);
    expect(second.ok).toBe(true);
    expect([...second.registeredSlots].sort()).toEqual(firstSlots);
    expect([...listDshPluginModuleIds()].sort()).toEqual([...firstModules].sort());
  });
});
