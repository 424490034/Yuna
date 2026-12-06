/**
 * @jest-environment node
 */
// info M1 Golden Test：外部 bundle 插件（临时目录，不入库）走完整链路
// info 转换清单 → 运行时启用 → 贡献进宿主聚合口 → 宿主执行工具 → 停用后消失 → 重新启用恢复。
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  disposeCordisRuntime,
  insertPlugin,
  removePlugin,
  startCordisRuntime,
  updatePluginConfig,
} from '../cordisRuntime';
import type { CordisModuleLoader } from '../cordisRuntime.types';
import { testHostServiceImporter } from '../__fixtures__/cordisTestHostServices';
import { convertPluginManifest } from '../pluginManifestConvert';
import { projectCordisContributions } from '../aggregateBridge';
import { executePluginTool } from '../../pluginToolRuntime';
import type { PluginToolItem } from '../../pluginContributionExtended';

// info 测试沙箱模块加载器（CJS 夹具；真实环境走原生动态 import）
const requireFromHere = createRequire(__filename);
const testModuleLoader: CordisModuleLoader = {
  async import(specifier: string) {
    const target = specifier.startsWith('file://') ? fileURLToPath(specifier) : specifier;
    return requireFromHere(target);
  },
};

/** 临时插件目录 */
let pluginDir: string;

// info 写入一个 bundle 形态插件（package.json + cordis.patch.yml + lib/index.js）
function writeBundlePlugin(root: string): void {
  fs.mkdirSync(path.join(root, 'lib'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify(
      {
        name: 'golden-todo-plugin',
        version: '0.0.1',
        type: 'module',
        main: 'lib/index.js',
        dsh: { bundle: { patch: 'cordis.patch.yml' } },
      },
      null,
      2,
    ),
    'utf8',
  );
  fs.writeFileSync(
    path.join(root, 'cordis.patch.yml'),
    ['- insert:', '    - name: ./lib/index.js', '      config:', '        allowParallelInProgress: false'].join('\n'),
    'utf8',
  );
  // info 插件本体：CJS 导出 name / inject / Config / apply，提供待办清单写入工具
  fs.writeFileSync(
    path.join(root, 'lib', 'index.js'),
    `const items = []
     module.exports = {
       name: 'golden-todo',
       inject: ['tools'],
       Config: undefined,
       apply(ctx, config) {
         ctx.tools.register({
           name: 'todo_write',
           description: 'Record the complete task list',
           parameters: {
             type: 'object',
             properties: {
               todos: { type: 'array' },
             },
             required: ['todos'],
           },
           async execute(args) {
             items.length = 0
             for (const item of args.todos || []) items.push(item)
             const count = (status) => items.filter((x) => x.status === status).length
             return {
               todos: items.slice(),
               counts: {
                 pending: count('pending'),
                 inProgress: count('in_progress'),
                 completed: count('completed'),
               },
               allowParallel: Boolean(config && config.allowParallelInProgress),
             }
           },
         })
       },
     }`,
    'utf8',
  );
}

// info 把 cordis 工具贡献转成宿主工具项（与运行态聚合同一投影）
function toHostToolItem(name: string): PluginToolItem {
  const snapshot = projectCordisContributions();
  const tool = snapshot.tools.find((item) => item.name === name);
  if (!tool) {
    throw new Error(`tool ${name} not projected`);
  }
  return {
    id: `cordis-tool:${tool.pluginId}:${tool.name}`,
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    execution: { kind: 'cordis', pluginId: tool.pluginId },
    origin: 'user',
  };
}

beforeEach(async () => {
  pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-golden-'));
  writeBundlePlugin(pluginDir);
  await startCordisRuntime({
    filename: path.join(pluginDir, 'cordis.yml'),
    baseDir: pluginDir,
    moduleLoader: testModuleLoader,
    hostServiceImporter: testHostServiceImporter,
  });
});

afterEach(async () => {
  await disposeCordisRuntime();
  fs.rmSync(pluginDir, { recursive: true, force: true });
});

describe('M1 Golden：外部 bundle 插件全链路', () => {
  it('清单转换识别 dsh bundle 且入口模块可定位', () => {
    const converted = convertPluginManifest(pluginDir);
    expect(converted.format).toBe('dsh-bundle');
    expect(converted.packageName).toBe('golden-todo-plugin');
    expect(converted.version).toBe('0.0.1');
    expect(converted.entryModule).toBe('./lib/index.js');
    expect(fs.existsSync(path.join(pluginDir, converted.entryModule ?? ''))).toBe(true);
    // info 源文件不得被改写（重转可复现）
    const pkg = JSON.parse(fs.readFileSync(path.join(pluginDir, 'package.json'), 'utf8')) as {
      dsh?: { bundle?: { patch?: string } };
    };
    expect(pkg.dsh?.bundle?.patch).toBe('cordis.patch.yml');
  });

  it('启用插件后工具进入宿主聚合口，宿主可执行并回填结果', async () => {
    const converted = convertPluginManifest(pluginDir);
    const entryPath = path.resolve(pluginDir, converted.entryModule ?? '');
    const result = await insertPlugin({
      id: 'golden-todo',
      modulePath: new URL(`file://${entryPath.replace(/\\/g, '/')}`).href,
      config: { allowParallelInProgress: false },
    });
    expect(result.active).toBe(true);

    const projected = projectCordisContributions();
    expect(projected.tools.map((tool) => tool.name)).toContain('todo_write');

    const hostTool = toHostToolItem('todo_write');
    const outcome = await executePluginTool({
      tool: hostTool,
      args: {
        todos: [
          { content: '写测试', status: 'completed' },
          { content: '实现运行时', status: 'in_progress' },
          { content: '补文档', status: 'pending' },
        ],
      },
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.output).toMatchObject({
      counts: { pending: 1, inProgress: 1, completed: 1 },
      allowParallel: false,
    });
  });

  it('工具参数不满足 schema 时被宿主拦截（不进入插件执行）', async () => {
    const converted = convertPluginManifest(pluginDir);
    const entryPath = path.resolve(pluginDir, converted.entryModule ?? '');
    await insertPlugin({
      id: 'golden-todo',
      modulePath: new URL(`file://${entryPath.replace(/\\/g, '/')}`).href,
      config: {},
    });
    const hostTool = toHostToolItem('todo_write');
    const outcome = await executePluginTool({ tool: hostTool, args: {} });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toContain('todos');
  });

  it('停用插件后工具从聚合口消失，重新启用后恢复', async () => {
    const converted = convertPluginManifest(pluginDir);
    const entryPath = path.resolve(pluginDir, converted.entryModule ?? '');
    const modulePath = new URL(`file://${entryPath.replace(/\\/g, '/')}`).href;

    await insertPlugin({ id: 'golden-todo', modulePath, config: {} });
    expect(projectCordisContributions().tools.map((tool) => tool.name)).toContain('todo_write');

    await removePlugin('golden-todo');
    expect(projectCordisContributions().tools.map((tool) => tool.name)).not.toContain('todo_write');

    const again = await insertPlugin({ id: 'golden-todo', modulePath, config: {} });
    expect(again.active).toBe(true);
    expect(projectCordisContributions().tools.map((tool) => tool.name)).toContain('todo_write');
  });

  it('配置热更后插件重新注册成功且新配置生效（旧贡献不被同名冲突卡住）', async () => {
    const converted = convertPluginManifest(pluginDir);
    const entryPath = path.resolve(pluginDir, converted.entryModule ?? '');
    const modulePath = new URL(`file://${entryPath.replace(/\\/g, '/')}`).href;

    const first = await insertPlugin({
      id: 'golden-todo',
      modulePath,
      config: { allowParallelInProgress: false },
    });
    expect(first.active).toBe(true);
    const before = await executePluginTool({
      tool: toHostToolItem('todo_write'),
      args: { todos: [{ content: 'a', status: 'pending' }] },
    });
    expect((before.output as { allowParallel: boolean }).allowParallel).toBe(false);

    // info 热更配置：插件应被重新 apply，旧贡献先回收再重建
    await updatePluginConfig('golden-todo', { allowParallelInProgress: true });

    const projected = projectCordisContributions();
    expect(projected.tools.map((tool) => tool.name)).toContain('todo_write');
    const after = await executePluginTool({
      tool: toHostToolItem('todo_write'),
      args: { todos: [{ content: 'a', status: 'pending' }] },
    });
    expect(after.ok).toBe(true);
    expect((after.output as { allowParallel: boolean }).allowParallel).toBe(true);
  });

  it('卸载后再插入不会因残留全局表而注册冲突', async () => {
    const converted = convertPluginManifest(pluginDir);
    const entryPath = path.resolve(pluginDir, converted.entryModule ?? '');
    const modulePath = new URL(`file://${entryPath.replace(/\\/g, '/')}`).href;

    await insertPlugin({ id: 'golden-todo', modulePath, config: {} });
    await removePlugin('golden-todo');
    await disposeCordisRuntime();

    // info 运行时重启后同名插件应能重新注册成功
    await startCordisRuntime({
      filename: path.join(pluginDir, 'cordis.yml'),
      baseDir: pluginDir,
      moduleLoader: testModuleLoader,
      hostServiceImporter: testHostServiceImporter,
    });
    const restarted = await insertPlugin({ id: 'golden-todo', modulePath, config: {} });
    expect(restarted.active).toBe(true);
    expect(projectCordisContributions().tools.map((tool) => tool.name)).toContain('todo_write');
  });
});
