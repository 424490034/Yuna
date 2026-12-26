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
  // info 2026-12-26 扩面：其余可激活的官方客户端 UI 子包（ui-chat/ui-session/ui-conversation 因依赖官方会话渲染面暂未纳入）
  '@deepseek-ai/dsh-client-ui-settings-account',
  '@deepseek-ai/dsh-client-ui-settings-general',
  '@deepseek-ai/dsh-client-ui-settings-models',
  '@deepseek-ai/dsh-client-ui-model-selection',
  '@deepseek-ai/dsh-client-ui-connectors',
  '@deepseek-ai/dsh-client-ui-agent-preset',
  '@deepseek-ai/dsh-client-ui-agent-team',
  '@deepseek-ai/dsh-client-ui-approval',
  '@deepseek-ai/dsh-client-ui-attachment',
  '@deepseek-ai/dsh-client-ui-deliverables',
  '@deepseek-ai/dsh-client-ui-reference',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-client-ui-file-actions',
  '@deepseek-ai/dsh-client-ui-read-aloud',
  '@deepseek-ai/dsh-client-ui-goal',
  '@deepseek-ai/dsh-client-ui-commands',
  '@deepseek-ai/dsh-client-ui-input-trigger',
  '@deepseek-ai/dsh-client-ui-jobs',
  '@deepseek-ai/dsh-client-ui-plan',
  '@deepseek-ai/dsh-client-ui-schedule',
  '@deepseek-ai/dsh-client-ui-permission-presets',
  '@deepseek-ai/dsh-client-ui-context-menu',
  '@deepseek-ai/dsh-client-ui-code-viewer',
  '@deepseek-ai/dsh-client-ui-message-feedback',
  // info 全量 105 个含 client.js 的官方包扫描后，再纳入其余 32 个可激活包（剩余 14 个失败包见兼容计划）
  '@deepseek-ai/dsh-api-remotes',
  '@deepseek-ai/dsh-client-ui-account-notifications',
  '@deepseek-ai/dsh-client-ui-brand-official',
  '@deepseek-ai/dsh-client-ui-connector-account',
  '@deepseek-ai/dsh-client-ui-device-info',
  '@deepseek-ai/dsh-client-ui-directory-picker-browse',
  '@deepseek-ai/dsh-client-ui-directory-picker-native',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-ui-entry-customization',
  '@deepseek-ai/dsh-client-ui-exec-host',
  '@deepseek-ai/dsh-client-ui-file-drag',
  '@deepseek-ai/dsh-client-ui-open-in-app',
  '@deepseek-ai/dsh-client-ui-plugin-market',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-responsive',
  '@deepseek-ai/dsh-client-ui-secret-mask',
  '@deepseek-ai/dsh-client-ui-session-panel',
  '@deepseek-ai/dsh-client-ui-session-status',
  '@deepseek-ai/dsh-client-ui-settings-session-log',
  '@deepseek-ai/dsh-client-ui-shortcuts',
  '@deepseek-ai/dsh-client-ui-sidebar-browser',
  '@deepseek-ai/dsh-client-ui-sidebar-files',
  '@deepseek-ai/dsh-client-ui-sidebar-terminal',
  '@deepseek-ai/dsh-client-ui-skill',
  '@deepseek-ai/dsh-client-ui-subagent',
  '@deepseek-ai/dsh-client-ui-theme',
  '@deepseek-ai/dsh-client-ui-tool',
  '@deepseek-ai/dsh-client-ui-user-questions',
  '@deepseek-ai/dsh-client-ui-workspace',
  '@deepseek-ai/dsh-cua',
  '@deepseek-ai/dsh-cua-animations',
  '@deepseek-ai/dsh-client-ui-cordis',
  // info SettingsFormModel 等价实现接入后纳入的官方设置类子包
  '@deepseek-ai/dsh-client-ui-settings-shell',
  '@deepseek-ai/dsh-client-ui-settings-agent-loop',
  '@deepseek-ai/dsh-client-ui-settings-subagent',
  '@deepseek-ai/dsh-client-ui-settings-web-search',
  '@deepseek-ai/dsh-client-ui-worktree',
  '@deepseek-ai/dsh-client-ui-layout',
];

/** IDE 未承接的官方槽（可激活但忽略的贡献）；其余客户端包应保持为空。 */
const EXPECTED_UNSUPPORTED: Readonly<Record<string, readonly string[]>> = {
	// info 官方 CUA 动画覆盖层槽尚未在宿主表面映射（app-cast.overlay）
	'@deepseek-ai/dsh-cua-animations': ['app-cast.overlay'],
	// info 官方布局根槽（root）尚未在 IDE 表面映射；其余槽位可正常收编
	'@deepseek-ai/dsh-client-ui-layout': ['root'],
};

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
