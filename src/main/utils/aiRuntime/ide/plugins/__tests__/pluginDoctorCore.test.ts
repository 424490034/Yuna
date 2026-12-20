/**
 * @jest-environment node
 */
/**
 * pluginDoctorCore 单元测试：四类证据的结论归类与一句话结论。
 */
import {
  buildPluginDoctorReport,
  resolveDoctorSeverity,
  type PluginDoctorInput,
} from '../pluginDoctorCore';

/** 构造全绿输入 */
function makeInput(overrides: Partial<PluginDoctorInput> = {}): PluginDoctorInput {
  return {
    installDir: '/plugins/demo',
    pluginName: 'demo',
    manifest: { recognized: true, format: 'dsh-bundle', entryModule: 'lib/index.js' },
    services: { missingServices: [], clientOnlyServices: [] },
    preflight: { blocked: false, blockingReasons: [], notApplicableReasons: [] },
    activation: { active: true },
    ...overrides,
  };
}

describe('resolveDoctorSeverity', () => {
  it('存在 error 即 error，其次 warn，全通过为 ok', () => {
    expect(
      resolveDoctorSeverity([
        { id: 'manifest', title: 'a', severity: 'ok', detail: '' },
        { id: 'services', title: 'b', severity: 'warn', detail: '' },
      ]),
    ).toBe('warn');
    expect(
      resolveDoctorSeverity([
        { id: 'manifest', title: 'a', severity: 'ok', detail: '' },
        { id: 'services', title: 'b', severity: 'error', detail: '' },
        { id: 'preflight', title: 'c', severity: 'warn', detail: '' },
      ]),
    ).toBe('error');
    expect(resolveDoctorSeverity([{ id: 'manifest', title: 'a', severity: 'ok', detail: '' }])).toBe('ok');
  });
});

describe('buildPluginDoctorReport', () => {
  it('全绿时四项均为 ok 且结论为可正常使用', () => {
    const report = buildPluginDoctorReport(makeInput());
    expect(report.severity).toBe('ok');
    expect(report.checks.map((check) => check.id)).toEqual([
      'manifest',
      'services',
      'preflight',
      'activation',
    ]);
    expect(report.checks.every((check) => check.severity === 'ok')).toBe(true);
    expect(report.summary).toContain('状态正常');
  });

  it('缺宿主服务时依赖项为 error 且列出缺口', () => {
    const report = buildPluginDoctorReport(
      makeInput({ services: { missingServices: ['mcpManager', 'terminalController'], clientOnlyServices: [] } }),
    );
    expect(report.severity).toBe('error');
    const services = report.checks.find((check) => check.id === 'services');
    expect(services?.severity).toBe('error');
    expect(services?.targets).toEqual(['mcpManager', 'terminalController']);
    expect(report.summary).toContain('插件无法使用');
  });

  it('仅缺客户端 UI 键时依赖项为 warn 而非 error', () => {
    const report = buildPluginDoctorReport(
      makeInput({ services: { missingServices: [], clientOnlyServices: ['slots', 'theme'] } }),
    );
    expect(report.checks.find((check) => check.id === 'services')?.severity).toBe('warn');
    expect(report.severity).toBe('warn');
    expect(report.summary).toContain('1 项提示');
  });

  it('清单不可识别为 error 并带出原因', () => {
    const report = buildPluginDoctorReport(
      makeInput({
        manifest: { recognized: false, format: null, entryModule: null, error: '未识别到受支持的插件清单' },
      }),
    );
    const manifest = report.checks.find((check) => check.id === 'manifest');
    expect(manifest?.severity).toBe('error');
    expect(manifest?.detail).toContain('未识别');
  });

  it('前置阻断优先于不适用提示', () => {
    const report = buildPluginDoctorReport(
      makeInput({
        preflight: {
          blocked: true,
          blockingReasons: ['缺少必需的命令：pnpm'],
          notApplicableReasons: ['该插件依赖客户端界面能力：slots'],
        },
      }),
    );
    const preflight = report.checks.find((check) => check.id === 'preflight');
    expect(preflight?.severity).toBe('error');
    expect(preflight?.detail).toContain('pnpm');
  });

  it('未激活时带出失败原因', () => {
    const report = buildPluginDoctorReport(
      makeInput({ activation: { active: false, error: 'invalid config: $.provider missing required value' } }),
    );
    const activation = report.checks.find((check) => check.id === 'activation');
    expect(activation?.severity).toBe('error');
    expect(activation?.detail).toContain('$.provider');
  });

  it('命中已知能力限制时给出 warn，使支持标签降为部分支持但不阻断安装', () => {
    const report = buildPluginDoctorReport(makeInput({
      compatibility: {
        limitations: [{
          id: 'account-ui',
          title: 'accountUi 占位',
          detail: 'IDE 无平台账号中心对应物',
        }],
      },
    }));
    expect(report.severity).toBe('warn');
    expect(report.checks.find((check) => check.id === 'compatibility')).toMatchObject({
      severity: 'warn',
      targets: ['account-ui'],
    });
    expect(report.summary).toContain('插件可用');
  });

  it('插件名缺省时取目录名', () => {
    const report = buildPluginDoctorReport(makeInput({ pluginName: undefined, installDir: '/plugins/my-plugin' }));
    expect(report.pluginName).toBe('my-plugin');
  });
});
