// info 桌面下载插件验收：真实安装示例插件、执行命令、切换启用状态并在 UI 中核对后卸载
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { assertCheck, postApi } from './helpers';
import type { AcceptanceCheck } from './types';

// info 示例插件标识
const PLUGIN_ID = 'example.hello-world';

// info 插件安装响应
interface InstallPluginResponse {
  // info 安装状态
  status: string;
  // info 已安装插件
  plugin?: {
    // info 插件清单
    manifest?: {
      // info 插件标识
      id?: string;
    };
  };
}

// info 插件列表响应
interface PluginListResponse {
  // info 插件列表
  plugins: Array<{
    // info 插件清单
    manifest: {
      // info 插件标识
      id: string;
      // info 插件名称
      name: string;
    };
    // info 是否启用
    enabled: boolean;
  }>;
}

// info 插件命令响应
interface PluginCommandResponse {
  // info 命令返回值
  result: unknown;
}

// info 插件切换响应
interface PluginToggleResponse {
  // info 更新后的插件
  plugin: {
    // info 是否启用
    enabled: boolean;
  };
}

/**
 * 准备签名示例插件与开发信任根
 * @param artifactsDir 产物目录
 * @returns 插件目录与信任根
 */
export function prepareSignedPlugin(artifactsDir: string): {
  sourcePath: string;
  trustRootPath: string;
} {
  const sourcePath = path.join(artifactsDir, 'desktop-plugin');
  const keyDir = path.join(artifactsDir, 'desktop-plugin-key');
  fs.rmSync(sourcePath, { recursive: true, force: true });
  fs.rmSync(keyDir, { recursive: true, force: true });
  fs.cpSync(
    path.resolve(process.cwd(), 'examples/download-plugins/hello-world'),
    sourcePath,
    { recursive: true },
  );
  const cli = path.resolve(process.cwd(), 'tools/plugin-cli/src/cli.ts');
  const runCli = (args: string[]): void => {
    const result = spawnSync('pnpm', ['exec', 'tsx', cli, ...args], {
      cwd: process.cwd(),
      shell: true,
      encoding: 'utf8',
      timeout: 120_000,
    });
    if (result.status !== 0) {
      throw new Error(
        `插件 CLI 执行失败：${(result.stderr || result.stdout || '').slice(-800)}`,
      );
    }
  };
  runCli(['keygen', '--out', keyDir, '--key-id', 'desktop-e2e']);
  runCli([
    'sign',
    sourcePath,
    '--key',
    path.join(keyDir, 'private-key.pem'),
    '--key-id',
    'desktop-e2e',
    '--force',
  ]);
  return {
    sourcePath,
    trustRootPath: path.join(keyDir, 'trusted-keys.json'),
  };
}

/**
 * 执行桌面插件生命周期验收
 * @param input 页面、端口与检查记录
 */
export async function runDesktopPluginPhase(input: {
  page: Page;
  servePort: number;
  checks: AcceptanceCheck[];
  artifactsDir: string;
  sourcePath: string;
}): Promise<void> {
  const { sourcePath } = input;
  let installed = false;
  try {
    const install = await postApi<InstallPluginResponse>(
      input.servePort,
      '/aria2/plugins/install',
      { sourcePath, confirm: true },
      120_000,
    );
    installed =
      install.status === 'installed' &&
      install.plugin?.manifest?.id === PLUGIN_ID;
    assertCheck(
      input.checks,
      '桌面插件安装',
      installed,
      `status=${install.status} id=${install.plugin?.manifest?.id ?? 'missing'}`,
      [sourcePath],
    );

    const list = await postApi<PluginListResponse>(
      input.servePort,
      '/aria2/plugins/list',
      {},
    );
    const plugin = list.plugins.find((item) => item.manifest.id === PLUGIN_ID);
    assertCheck(
      input.checks,
      '桌面插件列表可见',
      Boolean(plugin?.enabled),
      plugin
        ? `id=${plugin.manifest.id} enabled=${plugin.enabled}`
        : '未找到示例插件',
      [plugin?.manifest.name ?? 'missing'],
    );

    const command = await postApi<PluginCommandResponse>(
      input.servePort,
      '/aria2/plugins/command',
      {
        pluginId: PLUGIN_ID,
        commandId: 'inspect',
        payload: {
          task: {
            gid: 'desktop-e2e-gid',
            name: 'desktop-e2e.bin',
            status: 'active',
            dir: input.artifactsDir,
          },
          params: { note: 'desktop-e2e' },
        },
      },
    );
    const result =
      command.result && typeof command.result === 'object'
        ? (command.result as Record<string, unknown>)
        : {};
    assertCheck(
      input.checks,
      '桌面插件命令执行',
      result.gid === 'desktop-e2e-gid' && result.note === 'desktop-e2e',
      `gid=${String(result.gid ?? '')} note=${String(result.note ?? '')}`,
    );

    const disabled = await postApi<PluginToggleResponse>(
      input.servePort,
      '/aria2/plugins/toggle',
      { id: PLUGIN_ID, enabled: false },
    );
    assertCheck(
      input.checks,
      '桌面插件停用',
      disabled.plugin.enabled === false,
      `enabled=${disabled.plugin.enabled}`,
    );

    await input.page
      .locator('#downloadFlatApp nav button')
      .filter({ hasText: '插件' })
      .first()
      .click({ timeout: 10_000 });
    await input.page.waitForTimeout(1200);
    const text = await input.page.evaluate(
      () => document.querySelector('#downloadFlatApp')?.textContent ?? '',
    );
    assertCheck(
      input.checks,
      '桌面插件 UI 可见',
      text.includes('Hello World'),
      text.includes('Hello World') ? '插件页包含示例插件' : '插件页未包含示例插件',
    );
  } finally {
    if (installed) {
      await postApi(
        input.servePort,
        '/aria2/plugins/uninstall',
        { id: PLUGIN_ID },
        120_000,
      ).catch((error: unknown) => {
        assertCheck(
          input.checks,
          '桌面插件卸载清理',
          false,
          error instanceof Error ? error.message : String(error),
        );
      });
    }
  }
}
