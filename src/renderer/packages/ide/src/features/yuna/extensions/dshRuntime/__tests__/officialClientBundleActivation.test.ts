/**
 * @jest-environment jsdom
 */
/**
 * 官方客户端 UI bundle 实激活冒烟：直接执行 node_modules 中的真实 lib/client.js 源码，
 * 走宿主模块图与上下文桥，校验官方 UI 包能在 IDE 兼容层里完成激活。
 */
import fs from 'node:fs';
import path from 'node:path';
import { activateDshClientModule, resetDshClientActivationsForTest } from '../dshClientActivator';
import {
  clearPluginClientCache,
  configurePluginClientModuleEvaluator,
  configurePluginClientSourceFetcher,
} from '../../pluginClientLoader';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { registerDshPlaceholderModules, resetDshModulesForTest } from '../dshModuleRegistry';
import { bindDshConfigFormsShell, resetDshConfigFormsForTest } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshConfigFormsBridge';
import { sessionPanelActivityHub } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSessionPanelActivityHub';

/** 待验证的官方客户端包清单 */
const OFFICIAL_CLIENT_PACKAGES: readonly string[] = [
  '@deepseek-ai/dsh-client-ui-action-cards',
  '@deepseek-ai/dsh-client-ui-plugin-manager',
  '@deepseek-ai/dsh-client-ui-settings',
  '@deepseek-ai/dsh-client-ui-plugin-recommendations',
  '@deepseek-ai/dsh-client-ui-creation-recommendations',
  '@deepseek-ai/dsh-client-ui-office-frame-forwarding',
  '@deepseek-ai/dsh-client-ui-sidebar-documentpreview',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-shortcuts',
  '@deepseek-ai/dsh-client-resources',
  '@deepseek-ai/dsh-client-file-upload',
  // 说明：ui-renderer 需要官方 SlotCore 渲染内核，IDE 以自有 pluginSlotRegistry 替代该内核，不纳入冒烟
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-modules',
  '@deepseek-ai/dsh-client-hmr',
  '@deepseek-ai/dsh-client-script-realm',
  '@deepseek-ai/dsh-client-script-realm-iframe',
  '@deepseek-ai/dsh-client-product-analytics',
  '@deepseek-ai/dsh-client-remote-connection',
  '@deepseek-ai/dsh-message-quotes',
  '@deepseek-ai/dsh-session-log-export',
  '@deepseek-ai/dsh-timeline',
  '@deepseek-ai/dsh-session-auto-resume',
  '@deepseek-ai/dsh-device-hub',
  '@deepseek-ai/dsh-deepseek-chat-import',
  '@deepseek-ai/dsh-frame-forwarding',
  '@deepseek-ai/dsh-app-cast',
  '@deepseek-ai/dsh-cordis-client-runner',
  '@deepseek-ai/dsh-host-directory-picker-auto',
  '@deepseek-ai/dsh-shared-texture',
  '@deepseek-ai/dsh-api-job-controller',
  '@deepseek-ai/dsh-api-remote-access',
  '@deepseek-ai/dsh-api-terminal-controller',
  '@deepseek-ai/dsh-api-workspace-files',
  '@deepseek-ai/dsh-api-session-controller',
  '@deepseek-ai/dsh-api-workspace-controller',
];

/** IDE 未承接的官方槽；当前已消费的客户端包应保持为空。 */
const EXPECTED_UNSUPPORTED: Readonly<Record<string, readonly string[]>> = {};

/** url → 包名（source fetcher 按 URL 定位当前激活的 bundle 源码） */
const packageByUrl = new Map<string, string>();

/** 读取真实客户端 bundle 源码 */
function readClientSource(packageName: string): string {
  const file = path.join(process.cwd(), 'node_modules', ...packageName.split('/'), 'lib', 'client.js');
  return fs.readFileSync(file, 'utf8');
}

/** 读取官方包 dsh.client 声明的 inject/external（激活层据其注册占位模块） */
function readClientDeclaration(packageName: string): { inject?: string[]; external?: string[] } {
  const file = path.join(process.cwd(), 'node_modules', ...packageName.split('/'), 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8')) as { dsh?: { client?: { inject?: string[]; external?: string[] } } };
  return pkg.dsh?.client ?? {};
}

/** 受控求值器：直接执行 bundle 源码（jsdom 下 window 全局可用） */
async function evalSource(source: string): Promise<Record<string, unknown>> {
  new Function(source)();
  return {};
}

/** 构造最小宿主 shell（remote 调用一律 unavailable，不阻塞激活路径） */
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
  resetDshClientActivationsForTest();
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
  configurePluginClientSourceFetcher(null);
  configurePluginClientModuleEvaluator(null);
  clearPluginClientCache();
  resetDshModulesForTest();
  resetDshClientActivationsForTest();
  resetDshConfigFormsForTest();
  sessionPanelActivityHub.dispose();
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
});

describe('官方客户端 UI bundle 实激活', () => {
  it.each(OFFICIAL_CLIENT_PACKAGES)('%s 能在 IDE 兼容层激活', async (packageName) => {
    const url = `http://127.0.0.1:7100/client.js`;
    packageByUrl.set(url, packageName);
    const pluginId = `bundle:${packageName}`;
    const declaration = readClientDeclaration(packageName);
    registerDshPlaceholderModules([...(declaration.inject ?? []), ...(declaration.external ?? [])], pluginId);
    const result = await activateDshClientModule(pluginId, url);
    if (!result.ok) {
      throw new Error(`${packageName} 激活失败: ${result.error ?? 'unknown'}`);
    }
    expect(result.ok).toBe(true);
    expect(result.unsupportedSlots).toEqual([...(EXPECTED_UNSUPPORTED[packageName] ?? [])]);
    pluginSlotRegistry.dispose(pluginId);
  });
});
