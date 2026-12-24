/**
 * @jest-environment node
 */
// info cordis 依赖声明契约测试：主应用必须**直接声明** cordis 相关依赖，
// info 不能依赖 packages/dsh-bridge 的传递提升（否则版本漂移不可控、易出现双实例）。
// info 注：require(esm) 的实际加载能力由实机验证覆盖（jest 的 CJS transform 无法加载纯 ESM 包）。
import { createRequire } from 'node:module';
import path from 'node:path';

// info 项目根 package.json 绝对路径（测试文件位于 src/main/utils/aiRuntime/ide/plugins/cordis/__tests__/）
const projectRoot = path.resolve(__dirname, '../../../../../../../..');
const rootPkgPath = path.join(projectRoot, 'package.json');
// info 用 createRequire 读取 package.json（CJS 语义读文件，不经 jest transform）
const rootPkg = createRequire(rootPkgPath)(rootPkgPath) as {
  dependencies?: Record<string, string>;
};

// info 必须由主应用直接声明的依赖及其版本（锁定版本可避免依赖树出现两份 cordis 实例）
const REQUIRED_DIRECT_DEPS: Record<string, string> = {
  '@deepseek-ai/cordis': '4.2.2-alpha.3',
  '@deepseek-ai/cordis-plugin-loader': '1.2.2-alpha.3',
  '@deepseek-ai/cordis-plugin-include': '1.2.2-alpha.3',
  '@deepseek-ai/schemastery': '3.20.2-alpha.3',
};

describe('cordis 依赖声明契约', () => {
  it.each(Object.entries(REQUIRED_DIRECT_DEPS))(
    '主应用 package.json 直接声明 %s@%s',
    (name, version) => {
      expect(rootPkg.dependencies?.[name]).toBe(version);
    },
  );

  it('cordis 依赖不在 devDependencies（运行时必需，非仅开发期）', () => {
    const devDeps = (rootPkg as { devDependencies?: Record<string, string> }).devDependencies ?? {};
    for (const name of Object.keys(REQUIRED_DIRECT_DEPS)) {
      expect(devDeps[name]).toBeUndefined();
    }
  });
});
