/**
 * @jest-environment node
 */
// info 市场插件依赖安装参数、依赖声明读取与 scope 消歧的纯核心测试

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEPENDENCY_INSTALL_ARGS,
  assertScriptsDisabledArgs,
  buildDependencyInstallCommand,
  readDeclaredDependencies,
  resolveDependencyInstallArgs,
  resolvePluginInstallScope,
} from '../pluginDependencyInstall';

// info 创建临时插件目录并写入 package.json
function pluginDir(manifest: Record<string, unknown> | undefined): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-dep-'));
  if (manifest) {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest), 'utf8');
  }
  return dir;
}

describe('依赖安装参数', () => {
  it('固定生产依赖且禁止生命周期脚本', () => {
    expect([...DEPENDENCY_INSTALL_ARGS]).toEqual(['install', '--production', '--ignore-scripts']);
  });

  it('使用 execFile 参数数组而非 shell 字符串', () => {
    const command = buildDependencyInstallCommand('C:/pnpm/pnpm.cmd');
    expect(command.command).toBe('C:/pnpm/pnpm.cmd');
    expect(command.args).toEqual(['install', '--production', '--ignore-scripts']);
  });

  it('额外参数无法启用安装脚本', () => {
    const command = buildDependencyInstallCommand('pnpm', [
      '--ignore-scripts=false',
      '--foreground-scripts',
      '--no-ignore-scripts',
      '--loglevel=error',
      'false',
    ]);
    expect(command.args).toEqual(['install', '--production', '--ignore-scripts', '--loglevel=error']);
  });

  it('参数守卫剔除冲突项后仍保持禁用脚本', () => {
    expect(resolveDependencyInstallArgs(['--ignore-scripts=0', '--run-scripts', '--silent'])).toEqual([
      'install',
      '--production',
      '--ignore-scripts',
      '--silent',
    ]);
  });

  it('缺失禁用脚本或显式开启时直接拒绝', () => {
    expect(() => assertScriptsDisabledArgs(['install', '--production'])).toThrow(
      'plugin-dependency-install-scripts-enabled',
    );
    expect(() =>
      assertScriptsDisabledArgs(['install', '--production', '--ignore-scripts', '--ignore-scripts=false']),
    ).toThrow('plugin-dependency-install-scripts-enabled');
    expect(() => assertScriptsDisabledArgs([...DEPENDENCY_INSTALL_ARGS])).not.toThrow();
  });
});

describe('readDeclaredDependencies', () => {
  it('读取 dependencies 与 optionalDependencies 的包名并排序', () => {
    const dir = pluginDir({
      dependencies: { zeta: '1.0.0', alpha: '^2.0.0' },
      optionalDependencies: { beta: '3.0.0' },
    });
    expect(readDeclaredDependencies(dir)).toEqual(['alpha', 'beta', 'zeta']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('无 package.json 或无依赖声明时返回空数组', () => {
    const empty = pluginDir(undefined);
    const noDeps = pluginDir({ name: 'x' });
    expect(readDeclaredDependencies(empty)).toEqual([]);
    expect(readDeclaredDependencies(noDeps)).toEqual([]);
    fs.rmSync(empty, { recursive: true, force: true });
    fs.rmSync(noDeps, { recursive: true, force: true });
  });

  it('manifest 非法时返回空数组而不抛错', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-dep-'));
    fs.writeFileSync(path.join(dir, 'package.json'), '{not-json', 'utf8');
    expect(readDeclaredDependencies(dir)).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('安装 scope 消歧', () => {
  it('显式指定 scope 时直接采用', () => {
    expect(resolvePluginInstallScope({ requested: 'user', installedScopes: ['user', 'project'] })).toEqual({
      ok: true,
      scope: 'user',
    });
  });

  it('未指定且已双装时要求选择', () => {
    expect(
      resolvePluginInstallScope({ installedScopes: ['user', 'project'] }),
    ).toEqual({ ok: false, error: 'ambiguous-scope-requires-selection' });
  });

  it('仅一处安装时沿用该 scope', () => {
    expect(resolvePluginInstallScope({ installedScopes: ['project'] })).toEqual({
      ok: true,
      scope: 'project',
    });
  });

  it('无安装记录且未指定时要求 scope', () => {
    expect(resolvePluginInstallScope({})).toEqual({ ok: false, error: 'scope-required' });
  });

  it('非法 scope 返回错误', () => {
    expect(resolvePluginInstallScope({ requested: 'global' })).toEqual({
      ok: false,
      error: 'invalid-scope',
    });
  });
});
