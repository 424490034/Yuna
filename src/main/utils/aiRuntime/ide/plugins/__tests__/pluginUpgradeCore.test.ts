/**
 * pluginUpgradeCore 测试 — 插件升级版本变更分类与作用域解析
 *
 * 覆盖：语义化版本升级/降级/同版本重装、非语义化标签一律视为升级、
 * 作用域解析（单域/双域/未安装/指定域未安装）与预览行构建；
 * 以及自动更新严格守卫（只升不降、缺失/未声明/非法版本跳过）。
 */
import {
  buildUpgradePreviewRows,
  classifyVersionChange,
  decidePluginAutoUpdate,
  resolveUpgradePreviewReason,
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
    expect(classifyVersionChange('1.0.0-beta.1', '1.0.0')).toBe('upgrade');
    expect(classifyVersionChange('1.0.0', '1.0.0-beta.1')).toBe('downgrade');
    expect(classifyVersionChange('1.0.0-1', '1.0.0-alpha.1')).toBe('upgrade');
    expect(classifyVersionChange('1.0.0-alpha.1', '1.0.0-1')).toBe('downgrade');
    expect(classifyVersionChange('1.0.0-beta', '1.0.0-beta.1')).toBe('upgrade');
    expect(classifyVersionChange('1.0.0-beta.1', '1.0.0-beta')).toBe('downgrade');
  });

  it('非语义化标签顺序未知，不同标签一律视为升级', () => {
    expect(classifyVersionChange('nightly', 'stable')).toBe('upgrade');
    expect(classifyVersionChange('nightly', 'nightly')).toBe('reinstall');
  });
});

describe('decidePluginAutoUpdate 自动更新守卫', () => {
  it('目标为更高语义化版本时允许升级', () => {
    expect(decidePluginAutoUpdate({ from: '1.0.0', to: '1.1.0', targetDeclared: true })).toEqual({
      action: 'upgrade',
      from: '1.0.0',
      to: '1.1.0',
    });
  });

  it('目标低于当前版本时跳过并说明降级', () => {
    expect(decidePluginAutoUpdate({ from: '2.0.0', to: '1.0.0', targetDeclared: true })).toEqual({
      action: 'skip',
      reason: 'downgrade-not-allowed',
      from: '2.0.0',
      to: '1.0.0',
    });
  });

  it('目标等于当前版本时跳过，避免重复升级', () => {
    expect(decidePluginAutoUpdate({ from: '1.0.0', to: '1.0.0', targetDeclared: true })).toEqual({
      action: 'skip',
      reason: 'already-up-to-date',
      from: '1.0.0',
      to: '1.0.0',
    });
  });

  it('非法语义化版本一律跳过（含当前版本与目标版本）', () => {
    expect(decidePluginAutoUpdate({ from: 'nightly', to: '1.0.0', targetDeclared: true })).toEqual({
      action: 'skip',
      reason: 'invalid-semver',
      from: 'nightly',
      to: '1.0.0',
    });
    expect(decidePluginAutoUpdate({ from: '1.0.0', to: 'latest', targetDeclared: true })).toEqual({
      action: 'skip',
      reason: 'invalid-semver',
      from: '1.0.0',
      to: 'latest',
    });
  });

  it('缺失当前版本或目标版本时跳过并说明缺失项', () => {
    expect(decidePluginAutoUpdate({ from: null, to: '1.0.0', targetDeclared: true })).toEqual({
      action: 'skip',
      reason: 'missing-current-version',
      from: null,
      to: '1.0.0',
    });
    expect(decidePluginAutoUpdate({ from: '1.0.0', to: undefined, targetDeclared: true })).toEqual({
      action: 'skip',
      reason: 'missing-target-version',
      from: '1.0.0',
      to: null,
    });
    expect(decidePluginAutoUpdate({ from: '   ', to: '1.0.0', targetDeclared: true })).toEqual({
      action: 'skip',
      reason: 'missing-current-version',
      from: null,
      to: '1.0.0',
    });
  });

  it('目标版本未显式声明时跳过，避免回落到 0.0.0 被当作升级', () => {
    expect(decidePluginAutoUpdate({ from: '1.0.0', to: '0.0.0', targetDeclared: false })).toEqual({
      action: 'skip',
      reason: 'target-version-undeclared',
      from: '1.0.0',
      to: '0.0.0',
    });
  });

  it('预发布版本按现有语义化规则比较', () => {
    expect(decidePluginAutoUpdate({ from: '1.0.0', to: '1.0.1-beta.1', targetDeclared: true })).toMatchObject({
      action: 'upgrade',
    });
    expect(decidePluginAutoUpdate({ from: '1.0.1-beta.1', to: '1.0.1', targetDeclared: true })).toMatchObject({
      action: 'upgrade',
    });
    expect(decidePluginAutoUpdate({ from: '1.0.0-beta.2', to: '1.0.0-beta.10', targetDeclared: true })).toMatchObject({
      action: 'upgrade',
    });
    expect(decidePluginAutoUpdate({ from: '1.0.0-beta.1', to: '1.0.0', targetDeclared: true })).toMatchObject({
      action: 'upgrade',
    });
    expect(decidePluginAutoUpdate({ from: '1.0.0', to: '1.0.0-beta.1', targetDeclared: true })).toMatchObject({
      action: 'skip',
      reason: 'downgrade-not-allowed',
    });
    expect(decidePluginAutoUpdate({ from: '1.0.1-beta.1', to: '1.0.0', targetDeclared: true })).toMatchObject({
      action: 'skip',
      reason: 'downgrade-not-allowed',
    });
  });

  it('前导 v 与大小写预发布标识沿用现有比较规则', () => {
    expect(decidePluginAutoUpdate({ from: 'v1.0.0', to: '1.1.0', targetDeclared: true })).toMatchObject({
      action: 'upgrade',
    });
    // info 语义化预发布标识区分大小写，'beta' 按字符序高于 'Beta'
    expect(decidePluginAutoUpdate({ from: '1.0.0-Beta.1', to: '1.0.0-beta.1', targetDeclared: true })).toMatchObject({
      action: 'upgrade',
    });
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
      rows: [{ scope: 'user', from: '1.0.0', to: '1.1.0', change: 'upgrade', reason: 'upgrade' }],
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
      rows: [{ scope: 'project', from: null, to: '0.0.0', change: null, reason: 'missing-version' }],
    });
  });

  it('作用域解析失败时透传错误', () => {
    expect(buildUpgradePreviewRows({ installs: [], catalogVersion: '1.0.0', across: true })).toEqual({
      ok: false,
      error: 'plugin-not-installed',
    });
  });

  it('透传来源信任并标记未受信任的升级行', () => {
    expect(
      buildUpgradePreviewRows({
        installs: [{ scope: 'user', version: '1.0.0' }],
        catalogVersion: '2.0.0',
        across: false,
        trustedSource: false,
      }),
    ).toEqual({
      ok: true,
      rows: [
        { scope: 'user', from: '1.0.0', to: '2.0.0', change: 'upgrade', reason: 'untrusted-source' },
      ],
    });
  });
});

describe('resolveUpgradePreviewReason 预览原因', () => {
  it('合法升级、同版本重装与降级', () => {
    expect(resolveUpgradePreviewReason({ from: '1.0.0', to: '2.0.0' })).toBe('upgrade');
    expect(resolveUpgradePreviewReason({ from: '1.0.0', to: '1.0.0' })).toBe('reinstall');
    expect(resolveUpgradePreviewReason({ from: 'v1.0.0', to: '1.0.0' })).toBe('reinstall');
    expect(resolveUpgradePreviewReason({ from: '2.0.0', to: '1.0.0' })).toBe('downgrade');
  });

  it('缺失版本与非法版本', () => {
    expect(resolveUpgradePreviewReason({ from: null, to: '1.0.0' })).toBe('missing-version');
    expect(resolveUpgradePreviewReason({ from: '1.0.0', to: '   ' })).toBe('missing-version');
    expect(resolveUpgradePreviewReason({ from: '1.0.0', to: 'latest' })).toBe('invalid-version');
    expect(resolveUpgradePreviewReason({ from: 'nightly', to: 'stable' })).toBe('invalid-version');
  });

  it('来源未受信任仅覆盖可升级行，降级仍优先', () => {
    expect(resolveUpgradePreviewReason({ from: '1.0.0', to: '2.0.0', trustedSource: false })).toBe(
      'untrusted-source',
    );
    expect(resolveUpgradePreviewReason({ from: '2.0.0', to: '1.0.0', trustedSource: false })).toBe(
      'downgrade',
    );
  });
});
