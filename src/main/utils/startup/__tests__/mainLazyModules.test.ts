/**
 * 主进程启动导入图单测：校验延迟清单、静态导入边界、关键初始化与失败降级。
 */
import fs from 'fs';
import path from 'path';
import {
  MAIN_LAZY_MODULE_MANIFEST,
  loadMainLazyModuleSafely,
  mainLazyModules,
  type MainLazyModuleFailure,
} from '../mainLazyModules';

/** 主进程入口源码（用于结构断言） */
const mainSource = fs.readFileSync(
  path.resolve(__dirname, '../../..', 'main.ts'),
  'utf8',
);

/** 转义正则特殊字符 */
const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 判断源码是否存在指定模块的静态导入 */
const hasStaticImport = (source: string, specifier: string): boolean => {
  const escaped = escapeRegExp(specifier);
  const namedImport = new RegExp(`from\\s+['"]${escaped}['"]`);
  const sideEffectImport = new RegExp(`import\\s+['"]${escaped}['"]`);
  return namedImport.test(source) || sideEffectImport.test(source);
};

/** 关键初始化必须保持静态或关键阶段执行 */
const CRITICAL_STATIC_SPECIFIERS: readonly string[] = [
  './bootstrapUserData',
  './utils/appSettings/runtime',
  './utils/appSettings/startup',
  './utils/startup/startupCoordinator',
  './ipcRenderer',
  './ipcRenderer/ipcMain',
  './utils/nodeServer/store/ai/agentStore',
];

describe('主进程延迟模块清单', () => {
  it('模块标识唯一且描述完整', () => {
    const ids = MAIN_LAZY_MODULE_MANIFEST.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of MAIN_LAZY_MODULE_MANIFEST) {
      expect(entry.specifier.startsWith('./')).toBe(true);
      expect(entry.trigger.trim().length).toBeGreaterThan(0);
    }
  });

  it('每个清单项都提供可调用加载器', () => {
    for (const entry of MAIN_LAZY_MODULE_MANIFEST) {
      const loader = mainLazyModules[entry.id].load;
      expect(typeof loader).toBe('function');
    }
  });
});

describe('启动路径静态导入约束', () => {
  it('延迟模块不在 main.ts 中静态引入', () => {
    for (const entry of MAIN_LAZY_MODULE_MANIFEST) {
      expect(hasStaticImport(mainSource, entry.specifier)).toBe(false);
    }
  });

  it('关键初始化模块仍保持静态引入', () => {
    for (const specifier of CRITICAL_STATIC_SPECIFIERS) {
      expect(hasStaticImport(mainSource, specifier)).toBe(true);
    }
  });

  it('关键初始化阶段仍在首帧前执行', () => {
    expect(mainSource).toContain('runCritical()');
    expect(mainSource).toContain('create-program-folder');
    expect(mainSource).toContain('init-trace');
    expect(mainSource).toContain('connect-database');
    expect(mainSource).toContain('start-express');
  });

  it('Super Agent 模块加载器在主进程延后任务中初始化，不依赖窗口', () => {
    expect(mainSource).toContain("name: 'start-osa-server'");
    expect(mainSource).toContain('startSuperAgentService()');
    expect(mainSource).toContain('./utils/superAgent/SuperAgentServiceRuntime');
    expect(hasStaticImport(mainSource, './utils/osa/serverHost/osaServerHost')).toBe(
      false,
    );
  });
});

describe('延迟模块失败降级', () => {
  it('加载失败时返回 null 并回调失败信息', async () => {
    const failures: MainLazyModuleFailure[] = [];
    const module = await loadMainLazyModuleSafely({
      id: 'failed-module',
      load: async () => {
        throw new Error('模块加载失败');
      },
      onFailure: (failure) => failures.push(failure),
    });
    expect(module).toBeNull();
    expect(failures).toHaveLength(1);
    expect(failures[0]?.id).toBe('failed-module');
  });

  it('加载成功时返回模块且不触发失败回调', async () => {
    let failed = false;
    const module = await loadMainLazyModuleSafely({
      id: 'ok-module',
      load: async () => ({ value: 1 }),
      onFailure: () => {
        failed = true;
      },
    });
    expect(module).toEqual({ value: 1 });
    expect(failed).toBe(false);
  });
});

describe('启动耗时基线（默认跳过，需真实进程采集）', () => {
  it.skip('采集主进程模块求值耗时与静态导入数', () => {
    // 方法：在 Electron 主进程入口注入 process.hrtime.bigint()，
    // 记录第一个 import 求值前与 app ready 触发的耗时；
    // 同时用 Node 脚本统计 main.ts 静态导入数量，对比改造前后差值。
    // 该基线依赖真实打包/开发进程，单测环境不执行。
  });
});
