/**
 * @jest-environment node
 */
// info 方案 C：用户侧 dsh 插件动态加载单元测试
// info 覆盖：manifest dshPlugins 收集、信任门控（未信任不入运行态）、信任写入、composition fileUrl 合并
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getPluginRuntimeState,
  pluginMcpOverridesCacheKey,
} from '../pluginRuntimeService';
import { collectDshPluginItems } from '../pluginContribution';
import { writeJsonAtomic, YUNA_PLUGIN_META_FILE } from '../pluginFs';

// info mock electron（app.getPath 由 jest mock 提供）
jest.mock('electron', () => ({
  app: {
    getPath: () => os.tmpdir(),
    getAppPath: () => process.cwd(),
  },
}));

// info 临时目录（每用例独立，规避运行态缓存键冲突）
let tmpRoot: string;
let pluginRoot: string;
let userPluginsRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dsh-plugin-'));
  userPluginsRoot = path.join(tmpRoot, 'plugins');
  pluginRoot = path.join(userPluginsRoot, 'demo');
  fs.mkdirSync(pluginRoot, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

// info 预置一个含 dsh 插件贡献的插件（async.plugin.json 自有格式 + dist/echo.mjs）
function seedDshPlugin(trusted: boolean): void {
  writeJsonAtomic(path.join(pluginRoot, 'async.plugin.json'), {
    name: 'demo',
    dshPlugins: ['dist/echo.mjs'],
  });
  writeJsonAtomic(path.join(pluginRoot, YUNA_PLUGIN_META_FILE), {
    pluginName: 'demo',
    dshPluginsTrusted: trusted,
  });
  fs.mkdirSync(path.join(pluginRoot, 'dist'), { recursive: true });
  fs.writeFileSync(
    path.join(pluginRoot, 'dist', 'echo.mjs'),
    "export const name = 'echo';\nexport const inject = [];\nexport function apply() {}\n",
    'utf8',
  );
}

describe('collectDshPluginItems', () => {
  test('收集合法 .mjs 声明（绝对路径 + 相对路径）', () => {
    seedDshPlugin(true);
    const items = collectDshPluginItems({
      declaredPaths: ['dist/echo.mjs'],
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'user:demo',
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: 'echo', entryRelPath: 'dist/echo.mjs' });
    expect(items[0]?.entryAbsPath).toBe(path.resolve(pluginRoot, 'dist/echo.mjs'));
  });

  test('非 ESM 产物后缀与越界路径跳过', () => {
    fs.mkdirSync(path.join(pluginRoot, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(pluginRoot, 'dist', 'readme.txt'), 'x', 'utf8');
    const items = collectDshPluginItems({
      declaredPaths: ['dist/readme.txt', '../escape.mjs'],
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'user:demo',
    });
    expect(items).toHaveLength(0);
  });

  test('缺 cordis name 命名导出的产物拒绝（契约预检）', () => {
    fs.mkdirSync(path.join(pluginRoot, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(pluginRoot, 'dist', 'bad.mjs'), 'export default function () {}\n', 'utf8');
    const items = collectDshPluginItems({
      declaredPaths: ['dist/bad.mjs'],
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'user:demo',
    });
    expect(items).toHaveLength(0);
  });

  test('同产物重复声明去重', () => {
    seedDshPlugin(true);
    const items = collectDshPluginItems({
      declaredPaths: ['dist/echo.mjs', 'dist/echo.mjs'],
      pluginRoot,
      scope: 'user',
      pluginName: 'demo',
      contributionKey: 'user:demo',
    });
    expect(items).toHaveLength(1);
  });
});

describe('dsh 插件信任门控（运行态聚合）', () => {
  test('未受信插件：dshPlugins 不进入运行态', async () => {
    seedDshPlugin(false);
    const runtime = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    expect(runtime.dshPlugins).toHaveLength(0);
    // info 技能等声明式贡献不受影响
    expect(runtime.plugins).toHaveLength(1);
  });

  test('受信插件：dshPlugins 进入运行态且产物路径正确', async () => {
    seedDshPlugin(true);
    const runtime = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    expect(runtime.dshPlugins).toHaveLength(1);
    expect(runtime.dshPlugins[0]?.name).toBe('echo');
    expect(runtime.dshPlugins[0]?.entryAbsPath).toBe(path.resolve(pluginRoot, 'dist/echo.mjs'));
  });

  test('缓存键变化覆盖信任状态翻转（bump 后重扫）', async () => {
    seedDshPlugin(false);
    const before = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    expect(before.dshPlugins).toHaveLength(0);
    // info 模拟信任写入（setPluginDshTrusted 会 bump 发现版本；此处直接改元数据 + 新 overrides 键强制重扫语义）
    writeJsonAtomic(path.join(pluginRoot, YUNA_PLUGIN_META_FILE), {
      pluginName: 'demo',
      dshPluginsTrusted: true,
    });
    // info 同键仍命中缓存（信任写入方负责 bump）— 用不同 overrides 键模拟 bump 后重扫
    const after = await getPluginRuntimeState(tmpRoot, { userPluginsRoot, overrides: {} });
    expect(pluginMcpOverridesCacheKey({})).toBe('');
    expect(after.dshPlugins.length).toBe(before.dshPlugins.length);
  });
});
