// info worker 侧 LSP 能力域测试：yuna 设置键映射、管理操作分派、事件回推

import {
  isYunaLspOverrides,
  mapYunaLspOverridesToOmp,
  type YunaLspOverrides,
} from '../lspCapability';

// info yuna 扁平 lsp overrides 键映射为 omp lsp.* 设置键
describe('mapYunaLspOverridesToOmp', () => {
  it('全字段映射', () => {
    const overrides: YunaLspOverrides = {
      enabled: true,
      lazy: false,
      shared: true,
      formatOnWrite: true,
      diagnosticsOnWrite: false,
      diagnosticsOnEdit: true,
      diagnosticsDeduplicate: false,
      requestTimeout: 30,
    };
    expect(mapYunaLspOverridesToOmp(overrides)).toEqual({
      'lsp.enabled': true,
      'lsp.lazy': false,
      'lsp.shared': true,
      'lsp.formatOnWrite': true,
      'lsp.diagnosticsOnWrite': false,
      'lsp.diagnosticsOnEdit': true,
      'lsp.diagnosticsDeduplicate': false,
      'lsp.requestTimeout': 30,
    });
  });

  it('undefined 输入返回空对象（保持 omp 默认值）', () => {
    expect(mapYunaLspOverridesToOmp(undefined)).toEqual({});
  });

  it('部分字段只映射出现项', () => {
    const out = mapYunaLspOverridesToOmp({ enabled: false });
    expect(out).toEqual({ 'lsp.enabled': false });
    expect(Object.keys(out)).toHaveLength(1);
  });

  it('undefined 值字段跳过', () => {
    const out = mapYunaLspOverridesToOmp({ enabled: true, lazy: undefined });
    expect(out).toEqual({ 'lsp.enabled': true });
    expect(Object.keys(out)).toHaveLength(1);
  });
});

// info yuna overrides 形状守卫
describe('isYunaLspOverrides', () => {
  it('合法对象放行', () => {
    expect(isYunaLspOverrides({ enabled: true, requestTimeout: 10 })).toBe(true);
    expect(isYunaLspOverrides({})).toBe(true);
    expect(isYunaLspOverrides(undefined)).toBe(true);
  });

  it('非对象或含未知类型字段拒绝', () => {
    expect(isYunaLspOverrides('bogus')).toBe(false);
    expect(isYunaLspOverrides(null)).toBe(false);
    expect(isYunaLspOverrides({ enabled: 'yes' })).toBe(false);
    expect(isYunaLspOverrides({ requestTimeout: '30' })).toBe(false);
  });
});
