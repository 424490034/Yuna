/**
 * @jest-environment node
 */
/**
 * pluginBuildApprovalCore 单元测试：四态判定、记住选择、origin 元数据归一。
 */
import {
  buildPluginOriginMetadata,
  detectPluginBuildRequirement,
  resolveBuildApproval,
} from '../pluginBuildApprovalCore';

describe('detectPluginBuildRequirement', () => {
  it('按生命周期顺序检出会执行代码的脚本', () => {
    const requirement = detectPluginBuildRequirement({
      scripts: { postinstall: 'node setup.js', test: 'jest', preinstall: 'node pre.js' },
    });
    expect(requirement.hasBuildScripts).toBe(true);
    expect(requirement.scripts).toEqual([
      { name: 'preinstall', command: 'node pre.js' },
      { name: 'postinstall', command: 'node setup.js' },
    ]);
  });

  it('忽略非生命周期脚本（test/build/lint 不在安装期执行）', () => {
    const requirement = detectPluginBuildRequirement({
      scripts: { build: 'tsc', test: 'jest', lint: 'eslint .' },
    });
    expect(requirement.hasBuildScripts).toBe(false);
    expect(requirement.scripts).toEqual([]);
  });

  it('package.json 非对象或缺失 scripts 时按无构建处理', () => {
    expect(detectPluginBuildRequirement(null).hasBuildScripts).toBe(false);
    expect(detectPluginBuildRequirement([]).hasBuildScripts).toBe(false);
    expect(detectPluginBuildRequirement({}).hasBuildScripts).toBe(false);
    expect(detectPluginBuildRequirement({ scripts: 'oops' }).hasBuildScripts).toBe(false);
  });

  it('空白脚本命令不计入构建需求', () => {
    expect(detectPluginBuildRequirement({ scripts: { postinstall: '   ' } }).hasBuildScripts).toBe(false);
  });
});

describe('resolveBuildApproval', () => {
  it('无构建脚本时恒为 not-needed', () => {
    expect(resolveBuildApproval({ pluginName: 'p', hasBuildScripts: false })).toMatchObject({
      decision: 'not-needed',
      allowBuild: false,
      awaitingApproval: false,
    });
  });

  it('未表态时挂起等待确认', () => {
    const verdict = resolveBuildApproval({ pluginName: 'demo', hasBuildScripts: true });
    expect(verdict.decision).toBe('ask');
    expect(verdict.awaitingApproval).toBe(true);
    expect(verdict.allowBuild).toBe(false);
    expect(verdict.detail).toContain('demo');
  });

  it('显式放行时允许构建并记为需持久化', () => {
    const verdict = resolveBuildApproval({ pluginName: 'p', hasBuildScripts: true, decision: 'allow' });
    expect(verdict.decision).toBe('allow');
    expect(verdict.allowBuild).toBe(true);
    expect(verdict.persistChoice).toBe(true);
  });

  it('已记住的放行不再重复持久化', () => {
    const verdict = resolveBuildApproval({
      pluginName: 'p',
      hasBuildScripts: true,
      decision: 'allow',
      remembered: true,
    });
    expect(verdict.persistChoice).toBe(false);
  });

  it('显式拒绝时跳过构建但安装继续', () => {
    const verdict = resolveBuildApproval({ pluginName: 'p', hasBuildScripts: true, decision: 'deny' });
    expect(verdict.decision).toBe('deny');
    expect(verdict.allowBuild).toBe(false);
    expect(verdict.awaitingApproval).toBe(false);
    expect(verdict.detail).toContain('跳过构建安装');
  });

  it('decision 为 null 等价于未表态', () => {
    expect(
      resolveBuildApproval({ pluginName: 'p', hasBuildScripts: true, decision: null }).decision,
    ).toBe('ask');
  });
});

describe('buildPluginOriginMetadata', () => {
  it('归一来源字段', () => {
    const meta = buildPluginOriginMetadata({
      sourceKind: ' marketplace ',
      sourceRef: ' official ',
      installedAt: '2026-11-30T00:00:00.000Z',
      version: ' 1.2.3 ',
      sourceCommit: ' abc123 ',
    });
    expect(meta).toEqual({
      sourceKind: 'marketplace',
      sourceRef: 'official',
      installedAt: '2026-11-30T00:00:00.000Z',
      version: '1.2.3',
      sourceCommit: 'abc123',
    });
  });

  it('空字段回落为 null 或 unknown', () => {
    const meta = buildPluginOriginMetadata({ sourceKind: '  ', sourceRef: '  ', version: ' ' });
    expect(meta.sourceKind).toBe('unknown');
    expect(meta.sourceRef).toBeNull();
    expect(meta.version).toBeNull();
    expect(meta.sourceCommit).toBeNull();
    expect(meta.installedAt.length).toBeGreaterThan(0);
  });
});
