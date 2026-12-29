/**
 * @jest-environment jsdom
 */
/**
 * 应用预览浮层渲染用例：真实 app-cast bundle 经宿主 IPC 流收到窗口快照后，
 * 在 shell.overlay 槽位渲染真实浮层（标题、活动状态、关闭与失败重试）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IpcMainKey } from '../../../../../../../agent-chat/src/vendor/main/consts';
import { activateDshClientModule, resetDshClientActivationsForTest } from '../dshClientActivator';
import {
  clearPluginClientCache,
  configurePluginClientModuleEvaluator,
  configurePluginClientSourceFetcher,
} from '../../pluginClientLoader';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { PluginSlotOutlet } from '../../../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import { resetDshModulesForTest } from '../dshModuleRegistry';
import { resetDshConfigFormsForTest } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshConfigFormsBridge';
import { resetProvidedServicesForTest } from '../dshContextShim';
import { publishDshWorkspaceNavigationSnapshot } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceNavigationBridge';

/** 读取真实客户端 bundle 源码 */
function readBundle(pkg: string): string {
  return fs.readFileSync(path.join(process.cwd(), 'node_modules', '@deepseek-ai', pkg, 'lib', 'client.js'), 'utf8');
}

/** 受控求值器：直接执行 bundle 源码（jsdom 下 window 全局可用） */
async function evalSource(source: string): Promise<Record<string, unknown>> {
  new Function(source)();
  return {};
}

/** 等待微任务与短定时器收敛 */
async function settle(times = 5): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setTimeout(resolve, 15));
}

/** 当前测试脚本化的 bundle 源码 */
let bundleSource = '';

/** attach 请求记录 */
let attachRequests: Array<{ streamId: string; namespace: string; method: string; args: unknown[] }> = [];

/** 构造宿主 shell（记录 cordis:remoteCall 调用） */
const shellInvoke = jest.fn(async (channel: string): Promise<unknown> => {
  if (channel === 'cordis:remoteCall') {
    return { ok: true, value: { dismissed: true } };
  }
  return { ok: false, error: 'unhandled-channel' };
});

/** 推送帧的监听器表 */
let frameListeners = new Set<(frame: unknown) => void>();

/** 向指定流推送一帧 */
function emitTo(streamId: string, frame: Record<string, unknown>): void {
  for (const listener of frameListeners) {
    listener({ streamId, ...frame });
  }
}

/** 安装 fake IPC：attach 成功后回调由用例推送窗口快照 */
function installFakeIpc(): void {
  frameListeners = new Set();
  const ipc = {
    on: (channel: string, listener: (frame: unknown) => void): (() => void) => {
      if (channel === IpcMainKey.DshRemoteStreamFrame) {
        frameListeners.add(listener);
        return () => {
          frameListeners.delete(listener);
        };
      }
      return () => undefined;
    },
    invokeMessage: jest.fn(async (channel: string, args?: unknown[]) => {
      if (channel === IpcMainKey.DshRemoteStreamAttach) {
        const request = (args?.[0] ?? {}) as {
          streamId: string;
          namespace: string;
          method: string;
          args: unknown[];
        };
        attachRequests.push(request);
        return true;
      }
      if (channel === IpcMainKey.DshRemoteStreamDetach) {
        return true;
      }
      return undefined;
    }),
  };
  (window as unknown as { electron?: unknown }).electron = { ipcRenderer: ipc };
}

beforeEach(() => {
  bundleSource = '';
  attachRequests = [];
  resetProvidedServicesForTest();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  resetDshClientActivationsForTest();
  resetDshModulesForTest();
  clearPluginClientCache();
  resetDshConfigFormsForTest();
  pluginSlotRegistry.dispose('bundle:shared-texture');
  pluginSlotRegistry.dispose('bundle:frame-forwarding');
  pluginSlotRegistry.dispose('bundle:app-cast');
  (window as unknown as { yunaShell?: unknown }).yunaShell = { invoke: shellInvoke } as unknown as Window['yunaShell'];
  installFakeIpc();
  configurePluginClientSourceFetcher(async () => bundleSource);
  configurePluginClientModuleEvaluator(evalSource);
  delete (globalThis as { dshDesktop?: unknown }).dshDesktop;
});

afterEach(() => {
  cleanup();
  resetProvidedServicesForTest();
  jest.restoreAllMocks();
  pluginSlotRegistry.dispose('bundle:shared-texture');
  pluginSlotRegistry.dispose('bundle:frame-forwarding');
  pluginSlotRegistry.dispose('bundle:app-cast');
  configurePluginClientSourceFetcher(null);
  configurePluginClientModuleEvaluator(null);
  clearPluginClientCache();
  resetDshModulesForTest();
  resetDshClientActivationsForTest();
  resetDshConfigFormsForTest();
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
  delete (window as unknown as { electron?: unknown }).electron;
  delete (globalThis as { dshDesktop?: unknown }).dshDesktop;
});

describe('app-cast 预览浮层渲染', () => {
  it('收到窗口快照后在 shell.overlay 渲染真实浮层，关闭与失败重试可用', async () => {
    // Windows 上 appCast 的失败文案与权限入口由宿主语言包覆盖，固定平台保证断言跨环境一致
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    // 侧栏已挂载会话：app-cast 跟随该会话订阅窗口快照
    publishDshWorkspaceNavigationSnapshot({ sessionId: 'session-1' });
    // 共享纹理桥
    (globalThis as { dshDesktop?: unknown }).dshDesktop = {
      textures: { onFrame: () => () => undefined },
    };
    try {
      bundleSource = readBundle('dsh-shared-texture');
      await activateDshClientModule('bundle:shared-texture', 'http://127.0.0.1:7110/client.js');
      bundleSource = readBundle('dsh-frame-forwarding');
      await activateDshClientModule('bundle:frame-forwarding', 'http://127.0.0.1:7111/client.js');
      bundleSource = readBundle('dsh-app-cast');
      await activateDshClientModule('bundle:app-cast', 'http://127.0.0.1:7112/client.js');
      await settle();

      // 找到 appCast 流并推送首个窗口快照
      const attach = attachRequests.find(
        (request) => request.namespace === 'appCast' && request.method === 'events',
      );
      expect(attach).toBeDefined();
      const firstState = {
        id: 'win-1',
        status: 'starting',
        active: true,
        window: { appName: '记事本', title: '未命名' },
      };
      act(() => {
        emitTo(attach?.streamId ?? '', { value: [firstState] });
      });
      await settle();
      render(
        <PluginSlotOutlet
          slotId="shell.overlay"
          only="app-cast"
          context={{
            threadId: 'session-1',
            workspaceRoot: null,
            activeWorkflowId: null,
            t: (key: string) => key,
          }}
        />,
      );
      const panel = await screen.findByLabelText('记事本 · 未命名');
      expect(panel.getAttribute('aria-busy')).toBe('true');
      expect(panel.textContent).toContain('操作中');
      const close = screen.getByLabelText('关闭 记事本 · 未命名');
      fireEvent.click(close);
      await settle();
      expect(shellInvoke).toHaveBeenCalledWith(
        'cordis:remoteCall',
        expect.objectContaining({
          namespace: 'appCast',
          method: 'dismiss',
          args: ['win-1'],
        }),
      );

      // 失败快照：展示失败提示与重试入口
      act(() => {
        emitTo(attach?.streamId ?? '', {
          value: [
            {
              id: 'win-2',
              status: 'failed',
              active: true,
              failure: { code: 'screen-recording-required', detail: '缺少录屏权限' },
            },
          ],
        });
      });
      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeTruthy();
      });
      expect(screen.getByText('Windows 拒绝捕获此窗口，无法显示预览（常见于以管理员身份运行或受系统保护的窗口）')).toBeTruthy();
      let retryFeedback: unknown;
      const onRetryFeedback = (event: Event): void => {
        retryFeedback = (event as CustomEvent).detail;
      };
      window.addEventListener('yuna-shell:appCastRetry', onRetryFeedback);
      fireEvent.click(screen.getByText('重试'));
      await settle();
      window.removeEventListener('yuna-shell:appCastRetry', onRetryFeedback);
      expect(retryFeedback).toEqual({ ok: true });
      expect(shellInvoke).toHaveBeenCalledWith(
        'cordis:remoteCall',
        expect.objectContaining({
          namespace: 'appCast',
          method: 'retry',
          args: ['win-2'],
        }),
      );
      // 打开权限设置入口指向 ui-cua 设置页
      let settingsDetail: unknown;
      const onSettings = (event: Event): void => {
        settingsDetail = (event as CustomEvent).detail;
      };
      window.addEventListener('yuna:plugin-settings-open', onSettings);
      fireEvent.click(screen.getByText('查看电脑操作设置'));
      window.removeEventListener('yuna:plugin-settings-open', onSettings);
      expect(settingsDetail).toEqual({ sectionId: 'ui-cua' });
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
      act(() => {
        publishDshWorkspaceNavigationSnapshot({});
      });
    }
  });
});
