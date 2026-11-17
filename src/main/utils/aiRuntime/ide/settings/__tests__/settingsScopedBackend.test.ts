// info 项目设置落盘：用户层合并、缺失文件容错与并发写不丢更新
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { clearSettingsForTests, registerSetting, type SettingHandle } from '../settingsRegistryCore';
import {
  clearScopedSettingsWriteQueueForTests,
  readScopedSettingsLayers,
  writePathScopedSettingToDisk,
  writeProjectSettingToDisk,
} from '../settingsScopedBackend';

// info 当前用例临时目录
let workspaceRoot = '';

// info 注册并返回设置句柄
function makeHandle(id: string): SettingHandle {
  return registerSetting({ id, type: 'boolean', default: false });
}

// info 项目设置文件绝对路径
function projectFile(): string {
  return path.join(workspaceRoot, '.yuna', 'settings.json');
}

beforeEach(async () => {
  clearSettingsForTests();
  workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-scoped-settings-'));
});

afterEach(async () => {
  clearScopedSettingsWriteQueueForTests();
  await fs.rm(workspaceRoot, { recursive: true, force: true });
});

describe('settingsScopedBackend', () => {
  it('缺失项目文件时返回注入的用户层与空项目层', async () => {
    const layers = await readScopedSettingsLayers({
      workspaceRoot,
      platform: process.platform,
      readUserLayer: () => ({ 'a.flag': true }),
    });
    expect(layers).toEqual({ user: { 'a.flag': true }, project: {}, scopes: [] });
  });

  it('写入项目层后可读回，且保留其它既有键', async () => {
    const handle = makeHandle('a.flag');
    await fs.mkdir(path.dirname(projectFile()), { recursive: true });
    await fs.writeFile(projectFile(), JSON.stringify({ unknownKey: 1 }), 'utf8');
    await writeProjectSettingToDisk({ workspaceRoot, handle, value: true });
    const layers = await readScopedSettingsLayers({ workspaceRoot, platform: process.platform });
    expect(layers.project).toEqual({ 'a.flag': true });
    const raw = JSON.parse(await fs.readFile(projectFile(), 'utf8')) as Record<string, unknown>;
    expect(raw.unknownKey).toBe(1);
  });

  it('路径作用域写入按路径合并到已有条目', async () => {
    const handle = makeHandle('a.flag');
    await writePathScopedSettingToDisk({ workspaceRoot, handle, value: true, paths: ['src/app'] });
    await writePathScopedSettingToDisk({ workspaceRoot, handle, value: false, paths: ['src/app'] });
    const layers = await readScopedSettingsLayers({ workspaceRoot, platform: process.platform });
    expect(layers.scopes).toEqual([
      {
        paths: [path.join(workspaceRoot, 'src/app')],
        rawPaths: ['src/app'],
        values: { 'a.flag': false },
      },
    ]);
  });

  it('写回时保留用户原始相对路径写法', async () => {
    const handle = makeHandle('a.flag');
    await writePathScopedSettingToDisk({ workspaceRoot, handle, value: true, paths: ['src/app'] });
    const raw = JSON.parse(await fs.readFile(projectFile(), 'utf8')) as {
      pathScopes: Array<{ paths: string[] }>;
    };
    expect(raw.pathScopes[0].paths).toEqual(['src/app']);
  });

  it('绝对路径写回时保持绝对写法', async () => {
    const handle = makeHandle('a.flag');
    const absolute = path.join(workspaceRoot, 'packages', 'app');
    await writePathScopedSettingToDisk({ workspaceRoot, handle, value: true, paths: [absolute] });
    const raw = JSON.parse(await fs.readFile(projectFile(), 'utf8')) as {
      pathScopes: Array<{ paths: string[] }>;
    };
    expect(raw.pathScopes[0].paths).toEqual([absolute]);
  });

  it('大小写与分隔符差异归并到同一条路径作用域', async () => {
    const handle = makeHandle('a.flag');
    const platform = 'win32' as const;
    await writePathScopedSettingToDisk({
      workspaceRoot,
      handle,
      value: true,
      paths: ['src/app'],
      platform,
    });
    await writePathScopedSettingToDisk({
      workspaceRoot,
      handle,
      value: false,
      paths: ['src\\app'],
      platform,
    });
    await writePathScopedSettingToDisk({
      workspaceRoot,
      handle,
      value: true,
      paths: ['SRC/APP'],
      platform,
    });
    const raw = JSON.parse(await fs.readFile(projectFile(), 'utf8')) as {
      pathScopes: Array<{ paths: string[]; values: Record<string, unknown> }>;
    };
    expect(raw.pathScopes).toHaveLength(1);
    expect(raw.pathScopes[0].values['a.flag']).toBe(true);
  });

  it('写入时归并已存在的重复作用域条目', async () => {
    const handle = makeHandle('a.flag');
    const platform = 'win32' as const;
    await fs.mkdir(path.dirname(projectFile()), { recursive: true });
    await fs.writeFile(
      projectFile(),
      JSON.stringify({
        pathScopes: [
          { paths: ['src/app'], values: { 'a.flag': true } },
          { paths: ['SRC\\APP'], values: { 'a.other': true } },
        ],
      }),
      'utf8',
    );
    await writePathScopedSettingToDisk({
      workspaceRoot,
      handle,
      value: false,
      paths: ['src\\app'],
      platform,
    });
    const raw = JSON.parse(await fs.readFile(projectFile(), 'utf8')) as {
      pathScopes: Array<{ paths: string[]; values: Record<string, unknown> }>;
    };
    expect(raw.pathScopes).toHaveLength(1);
    expect(raw.pathScopes[0].values).toMatchObject({ 'a.flag': false, 'a.other': true });
  });

  it('并发写入全部落盘且无丢失更新', async () => {
    const handles = Array.from({ length: 8 }, (_, index) => makeHandle(`concurrent.flag${index}`));
    await Promise.all(
      handles.map((handle, index) => writeProjectSettingToDisk({ workspaceRoot, handle, value: index % 2 === 0 })),
    );
    const layers = await readScopedSettingsLayers({ workspaceRoot, platform: process.platform });
    expect(Object.keys(layers.project)).toHaveLength(handles.length);
    handles.forEach((handle, index) => {
      expect(layers.project[handle.id]).toBe(index % 2 === 0);
    });
  });

  it('并发读写时读取始终是完整可解析快照', async () => {
    const handle = makeHandle('racy.flag');
    const writes = Array.from({ length: 10 }, (_, index) =>
      writeProjectSettingToDisk({ workspaceRoot, handle, value: index % 2 === 0 }),
    );
    const reads = Array.from({ length: 10 }, () => readScopedSettingsLayers({ workspaceRoot, platform: process.platform }));
    const results = await Promise.all([...writes, ...reads]);
    for (const result of results) {
      if (result && typeof result === 'object' && 'project' in result) {
        expect(typeof result.project).toBe('object');
      }
    }
    const finalLayers = await readScopedSettingsLayers({ workspaceRoot, platform: process.platform });
    expect(finalLayers.project['racy.flag']).toBeDefined();
  });
});
