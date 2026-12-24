// surface 差异矩阵与形态解析测试
import { AGENT_CHAT_SURFACE_PRESETS, resolveSurfacePreset } from '../runtime/surfaces';

describe('agent-chat surface 差异矩阵', () => {
  it('sidebar 缺省 full 形态且走 app 域', () => {
    expect(resolveSurfacePreset('sidebar')).toEqual({
      variant: 'full',
      featureType: 'app',
      supportsOpenFile: false,
      supportsRunCommand: true,
    });
  });

  it('ide 缺省 compact 形态且支持打开文件与执行命令', () => {
    const preset = resolveSurfacePreset('ide');
    expect(preset.variant).toBe('compact');
    expect(preset.featureType).toBe('app');
    expect(preset.supportsOpenFile).toBe(true);
    expect(preset.supportsRunCommand).toBe(true);
  });

  it('terminal 缺省走 terminal 域', () => {
    expect(resolveSurfacePreset('terminal')).toMatchObject({
      variant: 'compact',
      featureType: 'terminal',
      supportsRunCommand: true,
    });
  });

  it('browser 缺省走 browser 域且不支持命令执行', () => {
    expect(resolveSurfacePreset('browser')).toMatchObject({
      variant: 'compact',
      featureType: 'browser',
      supportsOpenFile: false,
      supportsRunCommand: false,
    });
  });

  it('四类 surface 预设齐全', () => {
    expect(Object.keys(AGENT_CHAT_SURFACE_PRESETS).sort()).toEqual([
      'browser',
      'ide',
      'sidebar',
      'terminal',
    ]);
  });

  it('显式 variant 覆盖 surface 默认形态且不影响其它字段', () => {
    const preset = resolveSurfacePreset('sidebar', 'compact');
    expect(preset.variant).toBe('compact');
    expect(preset.featureType).toBe('app');
    expect(preset.supportsRunCommand).toBe(true);
  });

  it('返回新对象，不修改预设表', () => {
    const preset = resolveSurfacePreset('terminal', 'full');
    preset.featureType = 'app';
    expect(AGENT_CHAT_SURFACE_PRESETS.terminal.featureType).toBe('terminal');
  });
});
