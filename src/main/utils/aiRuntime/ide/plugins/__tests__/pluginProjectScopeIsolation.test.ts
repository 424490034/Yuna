/**
 * @jest-environment node
 */
/**
 * 插件作用域隔离测试：项目域启停不影响用户域、跨项目不串、缓存键覆盖用户根。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

jest.mock('electron', () => ({
  app: {
    getPath: () => os.tmpdir(),
    getAppPath: () => process.cwd(),
  },
}));

import {
  getPluginRuntimeState,
  invalidatePluginRuntimeCache,
} from '../pluginRuntimeService';
import { bumpPluginDiscoveryVersion } from '../pluginDiscoveryVersion';
import { writeJsonAtomic } from '../pluginFs';

let root: string;
let userRoot: string;
let workspaceA: string;
let workspaceB: string;

/** 写入带命令的插件 */
function writePlugin(pluginDir: string, name: string, slash: string, body: string): void {
  fs.mkdirSync(pluginDir, { recursive: true });
  writeJsonAtomic(path.join(pluginDir, 'async.plugin.json'), {
    name,
    version: '1.0.0',
    contribution: { commands: [{ name: slash, body }] },
  });
}

/** 读取工作区项目插件目录 */
function projectPluginsRoot(workspaceRoot: string): string {
  return path.join(workspaceRoot, '.yuna', 'plugins');
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-scope-'));
  userRoot = path.join(root, 'user-plugins');
  workspaceA = path.join(root, 'workspace-a');
  workspaceB = path.join(root, 'workspace-b');
  fs.mkdirSync(userRoot, { recursive: true });
  fs.mkdirSync(workspaceA, { recursive: true });
  fs.mkdirSync(workspaceB, { recursive: true });
  invalidatePluginRuntimeCache();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('user/project 作用域隔离', () => {
  it('项目插件停用后回落到用户域同名插件，用户域不受影响', async () => {
    writePlugin(path.join(userRoot, 'shared'), 'shared', 'both', 'user body');
    const projectDir = path.join(projectPluginsRoot(workspaceA), 'shared');
    writePlugin(projectDir, 'shared', 'both', 'project body');

    const enabled = await getPluginRuntimeState(workspaceA, {
      userPluginsRoot: userRoot,
      overrides: {},
    });
    expect(enabled.commands.find((command) => command.slash === 'both')?.body).toBe('project body');

    // info 只停用项目域插件，用户域同名插件保持启用
    writeJsonAtomic(path.join(projectDir, '.yuna-plugin.json'), { pluginName: 'shared', disabled: true });
    bumpPluginDiscoveryVersion();
    invalidatePluginRuntimeCache();

    const disabled = await getPluginRuntimeState(workspaceA, {
      userPluginsRoot: userRoot,
      overrides: {},
    });
    expect(disabled.commands.find((command) => command.slash === 'both')?.body).toBe('user body');
    expect(disabled.plugins.find((plugin) => plugin.pluginName === 'shared')?.scope).toBe('user');
  });

  it('不同工作区项目插件互不串用', async () => {
    writePlugin(path.join(projectPluginsRoot(workspaceA), 'only-a'), 'only-a', 'cmd-a', 'a');
    writePlugin(path.join(projectPluginsRoot(workspaceB), 'only-b'), 'only-b', 'cmd-b', 'b');

    const stateA = await getPluginRuntimeState(workspaceA, {
      userPluginsRoot: userRoot,
      overrides: {},
    });
    const stateB = await getPluginRuntimeState(workspaceB, {
      userPluginsRoot: userRoot,
      overrides: {},
    });
    expect(stateA.commands.map((command) => command.slash)).toEqual(['cmd-a']);
    expect(stateB.commands.map((command) => command.slash)).toEqual(['cmd-b']);
  });

  it('用户插件根变化时缓存不复用旧结果', async () => {
    const otherUserRoot = path.join(root, 'other-user-plugins');
    writePlugin(path.join(userRoot, 'first'), 'first', 'first-cmd', 'first');
    writePlugin(path.join(otherUserRoot, 'second'), 'second', 'second-cmd', 'second');

    const first = await getPluginRuntimeState(workspaceA, {
      userPluginsRoot: userRoot,
      overrides: {},
    });
    const second = await getPluginRuntimeState(workspaceA, {
      userPluginsRoot: otherUserRoot,
      overrides: {},
    });
    expect(first.commands.map((command) => command.slash)).toEqual(['first-cmd']);
    expect(second.commands.map((command) => command.slash)).toEqual(['second-cmd']);
  });
});
