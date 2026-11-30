/**
 * @jest-environment node
 */
// info 插件前置检查核心测试：类型判定/严重级别/阻断汇总/声明解析/异常降级。
import {
  normalizePreflightSpecs,
  parsePreflightSpecs,
  runPluginPreflight,
  type PluginPreflightDetectors,
} from '../pluginPreflightCore';

/**
 * 造一个可配置的探测器集合
 *
 * @param overrides 覆盖项
 * @returns 探测器集合
 */
function makeDetectors(overrides: Partial<PluginPreflightDetectors> = {}): PluginPreflightDetectors {
  return {
    hasCommand: () => false,
    hasExecutable: () => false,
    hasService: () => false,
    ...overrides,
  };
}

describe('pluginPreflightCore', () => {
  it('全部通过时不阻断', () => {
    const report = runPluginPreflight(
      [
        { kind: 'command', target: 'node' },
        { kind: 'service', target: 'tools' },
      ],
      makeDetectors({ hasCommand: () => true, hasService: () => true }),
    );
    expect(report.blocked).toBe(false);
    expect(report.results.every((item) => item.ok)).toBe(true);
    expect(report.blockingReasons).toEqual([]);
  });

  it('阻断级失败进入 blocked 与摘要', () => {
    const report = runPluginPreflight(
      [{ kind: 'command', target: 'pnpm' }],
      makeDetectors({ hasCommand: () => false }),
    );
    expect(report.blocked).toBe(true);
    expect(report.blockingReasons).toEqual(['缺少必需的命令：pnpm']);
  });

  it('warning 级失败只记录不阻断', () => {
    const report = runPluginPreflight(
      [{ kind: 'executable', target: 'git', severity: 'warning' }],
      makeDetectors({ hasExecutable: () => false }),
    );
    expect(report.blocked).toBe(false);
    expect(report.results[0]).toMatchObject({
      kind: 'executable',
      target: 'git',
      severity: 'warning',
      ok: false,
    });
    expect(report.results[0].message).toContain('git');
  });

  it('自定义说明覆盖缺省文案', () => {
    const report = runPluginPreflight(
      [{ kind: 'service', target: 'approval', message: '需要工具审批能力' }],
      makeDetectors({ hasService: () => false }),
    );
    expect(report.blockingReasons).toEqual(['需要工具审批能力']);
  });

  it('探测器抛错按未通过处理且不外泄异常信息', () => {
    const report = runPluginPreflight(
      [{ kind: 'command', target: 'x' }],
      makeDetectors({
        hasCommand: () => {
          throw new Error('内部路径 /secret/path');
        },
      }),
    );
    expect(report.blocked).toBe(true);
    expect(JSON.stringify(report)).not.toContain('/secret/path');
  });

  it('归一化过滤空目标并补缺省严重级别', () => {
    const specs = normalizePreflightSpecs([
      { kind: 'command', target: '  ' },
      { kind: 'service', target: ' jobs ' },
    ]);
    expect(specs).toEqual([{ kind: 'service', target: 'jobs', severity: 'blocking' }]);
  });

  it('清单 preflight 段宽松解析：非法条目跳过', () => {
    expect(parsePreflightSpecs(undefined)).toEqual([]);
    expect(parsePreflightSpecs('bad')).toEqual([]);
    const specs = parsePreflightSpecs([
      { kind: 'command', target: 'node' },
      { kind: 'unknown', target: 'x' },
      { kind: 'service', target: '' },
      'not-an-object',
      { kind: 'service', target: 'tools', severity: 'warning' },
    ]);
    expect(specs).toEqual([
      { kind: 'command', target: 'node' },
      { kind: 'service', target: 'tools', severity: 'warning' },
    ]);
  });

  it('空声明视为通过', () => {
    const report = runPluginPreflight([], makeDetectors());
    expect(report).toEqual({ blocked: false, results: [], blockingReasons: [], notApplicableReasons: [] });
  });

  it('客户端 UI 服务缺失标为不适用且不阻断', () => {
    const report = runPluginPreflight(
      [
        { kind: 'service', target: 'slots' },
        { kind: 'service', target: 'theme' },
      ],
      makeDetectors({
        hasService: () => false,
        isClientOnlyService: (service) => service === 'slots' || service === 'theme',
      }),
    );
    expect(report.blocked).toBe(false);
    expect(report.blockingReasons).toEqual([]);
    expect(report.results.every((item) => item.notApplicable === true)).toBe(true);
    expect(report.notApplicableReasons).toHaveLength(2);
    expect(report.notApplicableReasons[0]).toContain('slots');
  });

  it('客户端键与真实缺失并存时只阻断真实缺口', () => {
    const report = runPluginPreflight(
      [
        { kind: 'service', target: 'slots' },
        { kind: 'service', target: 'mcpManager' },
      ],
      makeDetectors({
        hasService: () => false,
        isClientOnlyService: (service) => service === 'slots',
      }),
    );
    expect(report.blocked).toBe(true);
    expect(report.blockingReasons).toEqual(['IDE 未提供该插件所需的服务：mcpManager']);
    expect(report.notApplicableReasons).toHaveLength(1);
  });

  it('探测器提供已提供服务时客户端键判定不生效', () => {
    const report = runPluginPreflight(
      [{ kind: 'service', target: 'slots' }],
      makeDetectors({
        hasService: () => true,
        isClientOnlyService: () => true,
      }),
    );
    expect(report.blocked).toBe(false);
    expect(report.results[0].notApplicable).toBeUndefined();
    expect(report.notApplicableReasons).toEqual([]);
  });
});
