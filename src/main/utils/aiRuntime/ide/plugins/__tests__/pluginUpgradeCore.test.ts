/**
 * pluginUpgradeCore 测试 — 插件升级版本变更分类与作用域解析
 *
 * 覆盖：语义化版本升级/降级/同版本重装、非语义化标签一律视为升级、
 * 作用域解析（单域/双域/未安装/指定域未安装）与预览行构建。
 */
import {
  buildUpgradePreviewRows,
  classifyVersionChange,
  resolveUpgradeScopes,
} from '../pluginUpgradeCore';

describe('classifyVersionChange 版本变更分类', () => {
  it('语义化版本按数值比较：升级 / 降级 / 重装', () => {
    expect(classifyVersionChange('1.0.0', '1.2.0')).toBe('upgrade');
    expect(classifyVersionChange('1.10.0', '1.9.9')).toBe('downgrade');
    expect(classifyVersionChange('2.0.0', '2.0.0')).toBe('reinstall');
  });

  it('预发布版本低于同核心版本', () => {
    expect(classifyVersionChange('1.0.0', '1.0.1-beta.1')).toBe('upgrade');
    expect(classifyVersionChange('1.0.1-beta.1', '1.0.0')).toBe('downgrade');
    expect(classifyVersionChange('1.0.0-beta.2', '1.0.0-beta.10')).toBe('upgrade');
  });

  it('非语义化标签顺序未知，不同标签一律视为升级', () => {
    expect(classifyVersionChange('nightly', 'stable')).toBe('upgrade');
    expect(classifyVersionChange('nightly', 'nightly')).toBe('reinstall');
  });
});

describe('resolveUpgradeScopes 作用域解析', () => {
  const installs = [
    { scope: 'user' as const, version: '1.0.0' },
    { scope: 'project' as const, version: '1.0.0' },
  ];

  it('指定作用域时只升级该域', () => {
    expect(resolveUpgradeScopes({ installs, scope: 'project', across: false })).toEqual({
      ok: true,
      scopes: ['project'],
    });
  });

  it('未指定作用域且双域已安装时报歧义', () => {
    expect(resolveUpgradeScopes({ installs, across: false })).toEqual({
      ok: false,
      error: 'ambiguous-scope-requires-selection',
    });
  });

  it('未指定作用域时回落唯一已安装域', () => {
    expect(
      resolveUpgradeScopes({ installs: [{ scope: 'user', version: '1.0.0' }], across: false }),
    ).toEqual({ ok: true, scopes: ['user'] });
  });

  it('跨域升级按 project → user 顺序返回全部已安装域', () => {
    expect(resolveUpgradeScopes({ installs, across: true })).toEqual({
      ok: true,
      scopes: ['project', 'user'],
    });
  });

  it('未安装报 plugin-not-installed；指定域未安装报 scope-not-installed', () => {
    expect(resolveUpgradeScopes({ installs: [], across: false })).toEqual({
      ok: false,
      error: 'plugin-not-installed',
    });
    expect(
      resolveUpgradeScopes({ installs: [{ scope: 'user', version: '1.0.0' }], scope: 'project', across: false }),
    ).toEqual({ ok: false, error: 'scope-not-installed' });
  });
});

describe('buildUpgradePreviewRows 升级预览', () => {
  it('按已安装版本与目录版本生成变更行', () => {
    expect(
      buildUpgradePreviewRows({
        installs: [{ scope: 'user', version: '1.0.0' }],
        catalogVersion: '1.1.0',
        across: false,
      }),
    ).toEqual({
      ok: true,
      rows: [{ scope: 'user', from: '1.0.0', to: '1.1.0', change: 'upgrade' }],
    });
  });

  it('目录未声明版本时保留 null 且不臆测变更类型', () => {
    expect(
      buildUpgradePreviewRows({
        installs: [{ scope: 'project', version: null }],
        catalogVersion: '0.0.0',
        across: false,
      }),
    ).toEqual({
      ok: true,
      rows: [{ scope: 'project', from: null, to: '0.0.0', change: null }],
    });
  });

  it('作用域解析失败时透传错误', () => {
    expect(buildUpgradePreviewRows({ installs: [], catalogVersion: '1.0.0', across: true })).toEqual({
      ok: false,
      error: 'plugin-not-installed',
    });
  });
});
