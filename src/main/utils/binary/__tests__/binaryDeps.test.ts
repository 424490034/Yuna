// src/main/utils/binary/__tests__/binaryDeps.test.ts
import { installedRuntimeDependents, stripNpmPrefix, parseInstalledToolSpecs } from '../binaryDeps';

describe('binaryDeps', () => {
  it('stripNpmPrefix 去除 npm: 前缀', () => {
    expect(stripNpmPrefix('npm:@scope/pkg')).toBe('@scope/pkg');
    expect(stripNpmPrefix('claude')).toBe('claude');
  });

  it('parseInstalledToolSpecs 解析 mise 输出为 spec 列表', () => {
    const stdout = JSON.stringify({
      'npm:node': [{ version: '22.0.0' }],
      'npm:@scope/pkg': [{ version: '1.0.0' }],
    });
    expect(parseInstalledToolSpecs(stdout)).toEqual(['npm:node', 'npm:@scope/pkg']);
  });

  it('parseInstalledToolSpecs 非法输出抛错（fail-closed 依据）', () => {
    expect(() => parseInstalledToolSpecs('not-json')).toThrow();
  });

  it('installedRuntimeDependents 返回依赖被卸载工具的已装工具', async () => {
    // info node 已安装，npm 包依赖 node（RUNTIME_DEPS 模型），卸载 node 应阻断
    const runMise = async () => JSON.stringify({
      'npm:node': [{ version: '22.0.0' }],
      'npm:my-pkg': [{ version: '1.0.0' }],
    });
    // info tool 参数为裸名 node（无 npm: 前缀按裸名匹配 RUNTIME_DEPS 值）
    const dependents = await installedRuntimeDependents('node', { runMise });
    // info 依赖模型当前 npm→node，扫描 installed 中 npm 工具
    expect(dependents).toEqual(['my-pkg']);
  });
});
