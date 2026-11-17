/**
 * @jest-environment node
 */
/**
 * pluginProjectScopeCore 测试：作用域判定与缓存键隔离。
 */
import path from 'node:path';

import {
  buildPluginRuntimeCacheKey,
  isPathInsidePluginRoot,
  resolvePluginScopeForInstallDir,
} from '../pluginProjectScopeCore';

const roots = {
  userRoot: path.resolve('D:/app/yuna-plugins'),
  projectRoot: path.resolve('D:/ws/.yuna/plugins'),
};

describe('resolvePluginScopeForInstallDir', () => {
  it('识别用户域与项目域目录', () => {
    expect(resolvePluginScopeForInstallDir(path.join(roots.userRoot, 'a'), roots)).toBe('user');
    expect(resolvePluginScopeForInstallDir(path.join(roots.projectRoot, 'b'), roots)).toBe('project');
  });

  it('根外目录返回 null', () => {
    expect(resolvePluginScopeForInstallDir(path.resolve('D:/elsewhere/plugin'), roots)).toBeNull();
  });

  it('路径前缀相似但不属于根内时拒绝', () => {
    expect(isPathInsidePluginRoot(`${roots.userRoot}-evil`, roots.userRoot)).toBe(false);
    expect(isPathInsidePluginRoot(path.join(roots.userRoot, 'ok'), roots.userRoot)).toBe(true);
  });
});

describe('buildPluginRuntimeCacheKey', () => {
  const base = {
    discoveryVersion: 1,
    workspaceRoot: path.resolve('D:/ws'),
    userPluginsRoot: roots.userRoot,
    overridesKey: '',
  };

  it('工作区变化使缓存失效', () => {
    const left = buildPluginRuntimeCacheKey(base);
    const right = buildPluginRuntimeCacheKey({ ...base, workspaceRoot: path.resolve('D:/ws2') });
    expect(left).not.toBe(right);
  });

  it('用户插件根变化使缓存失效', () => {
    const left = buildPluginRuntimeCacheKey(base);
    const right = buildPluginRuntimeCacheKey({ ...base, userPluginsRoot: path.resolve('D:/app/other') });
    expect(left).not.toBe(right);
  });

  it('发现版本与 overrides 变化使缓存失效', () => {
    const left = buildPluginRuntimeCacheKey(base);
    expect(buildPluginRuntimeCacheKey({ ...base, discoveryVersion: 2 })).not.toBe(left);
    expect(buildPluginRuntimeCacheKey({ ...base, overridesKey: 'a:true' })).not.toBe(left);
  });

  it('无工作区使用稳定占位键', () => {
    const key = buildPluginRuntimeCacheKey({ ...base, workspaceRoot: null });
    expect(key).toContain('(none)');
  });
});
