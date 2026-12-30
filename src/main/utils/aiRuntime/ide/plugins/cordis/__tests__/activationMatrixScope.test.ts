/**
 * @jest-environment node
 */
// info 2.24 激活硬门禁的静态契约：矩阵范围必须覆盖 tool 家族与 connector 家族的全量包，
// info 且各包在根依赖树中显式声明（缺声明会让对应家族静默跳过，门禁形同虚设）。
// info 真实激活结论由 Electron 矩阵脚本产出（jest 沙箱无法加载纯 ESM 插件包）。
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

// info 项目根 package.json 绝对路径（测试文件位于 src/main/utils/aiRuntime/ide/plugins/cordis/__tests__/）
const projectRoot = path.resolve(__dirname, '../../../../../../../..');
const rootPkgPath = path.join(projectRoot, 'package.json');
const rootPkg = createRequire(rootPkgPath)(rootPkgPath) as {
  dependencies?: Record<string, string>;
};

describe('激活矩阵范围契约', () => {
  it('tool 家族与 connector 家族包均在根依赖中显式声明', async () => {
    const { TOOL_FAMILY_PACKAGES, CONNECTOR_FAMILY_PACKAGES } = await import(
      '../../../../../../../../scripts/cordis-activation-matrix'
    );
    const all = [...TOOL_FAMILY_PACKAGES, ...CONNECTOR_FAMILY_PACKAGES];
    const missing = all.filter((name) => !rootPkg.dependencies?.[name]);
    expect(missing).toEqual([]);
  });

  it('两家族均按 alpha 线整链声明（版本口径一致）', async () => {
    const { TOOL_FAMILY_PACKAGES, CONNECTOR_FAMILY_PACKAGES } = await import(
      '../../../../../../../../scripts/cordis-activation-matrix'
    );
    const all = [...TOOL_FAMILY_PACKAGES, ...CONNECTOR_FAMILY_PACKAGES];
    for (const name of all) {
      expect(rootPkg.dependencies?.[name]).toBe('0.4.1-alpha.1');
    }
  });

  it('两家族全部包均已实际安装（矩阵脚本对未安装包静默跳过，缺包必须在此暴露）', async () => {
    const { TOOL_FAMILY_PACKAGES, CONNECTOR_FAMILY_PACKAGES } = await import(
      '../../../../../../../../scripts/cordis-activation-matrix'
    );
    const all = [...TOOL_FAMILY_PACKAGES, ...CONNECTOR_FAMILY_PACKAGES];
    const notInstalled = all.filter(
      (name) => !existsSync(path.join(projectRoot, 'node_modules', name)),
    );
    expect(notInstalled).toEqual([]);
  });
});
