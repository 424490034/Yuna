import { filterCuaAcceptanceTools } from '../cuaAcceptanceToolFilterCore';

describe('filterCuaAcceptanceTools', () => {
  it('保留 cua 与 whale，删除 cua_run_code、cua_flow 及其他工具', () => {
    const cua = { name: 'cua' };
    const whale = { name: 'whale' };
    const tools: Record<string, unknown> = {
      cua,
      whale,
      cua_run_code: { name: 'cua_run_code' },
      cua_flow: { name: 'cua_flow' },
      job_output: { name: 'job_output' },
      write: { name: 'write' },
    };

    const retained = filterCuaAcceptanceTools(tools);

    expect(retained).toEqual(['cua', 'whale']);
    expect(tools.cua).toBe(cua);
    expect(tools.whale).toBe(whale);
    expect(Object.keys(tools)).toEqual(['cua', 'whale']);
  });

  it('未安装 whale 插件时只保留 cua', () => {
    const tools: Record<string, unknown> = {
      cua: {},
      cua_run_code: {},
      read: {},
    };

    expect(filterCuaAcceptanceTools(tools)).toEqual(['cua']);
  });
});
