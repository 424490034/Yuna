/**
 * @jest-environment node
 */
/**
 * cordisModuleReload 用例：静态依赖收集、版本追加重载、事务回滚与 CJS 缓存驱逐。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  appendCordisModuleRev,
  applyCordisModuleRevision,
  collectStaticLocalDependencies,
  createTrackedModuleLoader,
  prepareCordisModuleReload,
  readCordisModuleDependencies,
  recordCordisModuleDependency,
  resetCordisModuleReloadStateForTest,
} from '../cordisModuleReload';
import type { CordisModuleLoader } from '../cordisRuntime.types';

/** 每个用例独立的临时插件目录 */
let tempRoot: string;

/** 写一个本地模块文件 */
function writeFile(relativePath: string, content: string): string {
  const filePath = path.join(tempRoot, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

beforeEach(() => {
  resetCordisModuleReloadStateForTest();
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-module-reload-'));
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('appendCordisModuleRev', () => {
  it('按是否存在查询串追加版本参数，空版本原样返回', () => {
    expect(appendCordisModuleRev('file:///a/b.js', '3')).toBe('file:///a/b.js?__yuna_rev=3');
    expect(appendCordisModuleRev('file:///a/b.js?x=1', '3')).toBe('file:///a/b.js?x=1&__yuna_rev=3');
    expect(appendCordisModuleRev('file:///a/b.js', '')).toBe('file:///a/b.js');
  });
});

describe('collectStaticLocalDependencies', () => {
  it('递归收集静态 ESM/CJS 本地依赖并去重环路', () => {
    const entry = writeFile('lib/index.js', "import { value } from './dep.js';\nrequire('./extra.cjs');\n");
    const dep = writeFile('lib/dep.js', "export const value = 1;\nimport './cycle.js';\n");
    const cycle = writeFile('lib/cycle.js', "import './index.js';\n");
    const extra = writeFile('lib/extra.cjs', 'module.exports = { ok: true };\n');
    const deps = collectStaticLocalDependencies(entry);
    expect(deps.map((item) => path.resolve(item)).sort()).toEqual(
      [dep, cycle, extra].map((item) => path.resolve(item)).sort(),
    );
  });

  it('忽略裸包名与 node_modules 路径', () => {
    const entry = writeFile('lib/index.js', "import 'node:fs';\nimport 'some-lib';\n");
    expect(collectStaticLocalDependencies(entry)).toEqual([]);
  });
});

describe('createTrackedModuleLoader', () => {
  it('导入本地入口时记录入口自身与静态依赖', async () => {
    const entry = writeFile('lib/index.js', "require('./dep.cjs');\nmodule.exports = { name: 'fixture' };\n");
    const dep = writeFile('lib/dep.cjs', 'module.exports = 1;\n');
    const baseLoader: CordisModuleLoader = {
      async import() {
        return { default: { name: 'fixture' } };
      },
    };
    const tracked = createTrackedModuleLoader(baseLoader);
    await tracked.import(pathToFileURL(entry).href);
    const recorded = readCordisModuleDependencies(pathToFileURL(entry).href);
    expect(recorded.map((item) => path.resolve(item))).toEqual(
      expect.arrayContaining([path.resolve(entry), path.resolve(dep)]),
    );
  });

  it('相对路径按目录 baseUrl（Loader 语义）解析并记录到入口上下文', async () => {
    const pluginDir = path.join(tempRoot, 'plugin-a');
    const entry = path.join(pluginDir, 'lib', 'index.js');
    const sibling = path.join(pluginDir, 'lib', 'sibling.cjs');
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, 'module.exports = {};\n', 'utf8');
    fs.writeFileSync(sibling, 'module.exports = 1;\n', 'utf8');
    const seen: Array<{ specifier: string; baseUrl?: string }> = [];
    const tracked = createTrackedModuleLoader({
      async import(specifier: string, baseUrl?: string) {
        seen.push({ specifier, baseUrl });
        return {};
      },
    });
    await tracked.import('./lib/index.js', pluginDir);
    expect(seen[0]).toEqual({ specifier: './lib/index.js', baseUrl: pluginDir });
    const records = [...readCordisModuleDependencies(pathToFileURL(entry).href)];
    expect(records.map((item) => path.resolve(item))).toContain(path.resolve(entry));
  });

  it('升版后对本地入口追加版本查询参数', async () => {
    const entry = writeFile('lib/index.js', 'module.exports = { name: "fixture" };\n');
    const seen: string[] = [];
    const baseLoader: CordisModuleLoader = {
      async import(specifier: string) {
        seen.push(specifier);
        return {};
      },
    };
    const tracked = createTrackedModuleLoader(baseLoader);
    const entryUrl = pathToFileURL(entry).href;
    recordCordisModuleDependency(entryUrl, entry);
    const tx = prepareCordisModuleReload([entry]);
    await tracked.import(entryUrl);
    tx.commit();
    expect(seen[0]).toContain('__yuna_rev=');
  });
});

describe('prepareCordisModuleReload 事务', () => {
  it('依赖变更命中入口并升版入口与依赖，rollback 恢复版本表', async () => {
    const entry = writeFile('lib/index.js', "require('./dep.cjs');\n");
    const dep = writeFile('lib/dep.cjs', 'module.exports = 1;\n');
    const entryUrl = pathToFileURL(entry).href;
    recordCordisModuleDependency(entryUrl, entry);
    recordCordisModuleDependency(entryUrl, dep);

    const tx = prepareCordisModuleReload([dep]);
    expect(tx.affectedEntries).toContain(entryUrl);
    expect(tx.affectedPaths.map((item) => path.resolve(item))).toEqual(
      expect.arrayContaining([path.resolve(entry), path.resolve(dep)]),
    );

    const seen: string[] = [];
    const tracked = createTrackedModuleLoader({
      async import(specifier: string) {
        seen.push(specifier);
        return {};
      },
    });
    await tracked.import(entryUrl);
    const afterApply = seen[0];

    tx.rollback();
    seen.length = 0;
    await tracked.import(entryUrl);
    expect(seen[0]).toBe(entryUrl);
    expect(afterApply).toContain('__yuna_rev=');
  });

  it('commit 后回滚无效，版本表保持生效', async () => {
    const entry = writeFile('lib/index.js', 'module.exports = {};\n');
    const entryUrl = pathToFileURL(entry).href;
    recordCordisModuleDependency(entryUrl, entry);
    const tx = prepareCordisModuleReload([entry]);
    tx.commit();
    tx.rollback();
    const seen: string[] = [];
    const tracked = createTrackedModuleLoader({
      async import(specifier: string) {
        seen.push(specifier);
        return {};
      },
    });
    await tracked.import(entryUrl);
    expect(seen[0]).toContain('__yuna_rev=');
  });

  it('未命中任何入口时 affectedPaths 为空', () => {
    const unrelated = writeFile('other.cjs', 'module.exports = 1;\n');
    const tx = prepareCordisModuleReload([unrelated]);
    expect(tx.affectedPaths).toEqual([]);
    expect(tx.affectedEntries).toEqual([]);
    tx.commit();
  });

  it('未记录依赖的候选入口按静态依赖命中并升版入口与依赖', () => {
    const entry = writeFile('lib/index.js', "require('./dep.cjs');\n");
    const dep = writeFile('lib/dep.cjs', 'module.exports = 1;\n');
    const tx = prepareCordisModuleReload([dep], [entry]);
    expect(tx.affectedEntries).toContain(pathToFileURL(entry).href);
    expect(tx.affectedPaths.map((item) => path.resolve(item))).toEqual(
      expect.arrayContaining([path.resolve(entry), path.resolve(dep)]),
    );
    expect(applyCordisModuleRevision(pathToFileURL(dep).href)).toContain('__yuna_rev=');
    tx.rollback();
    expect(applyCordisModuleRevision(pathToFileURL(dep).href)).toBe(pathToFileURL(dep).href);
  });
});


