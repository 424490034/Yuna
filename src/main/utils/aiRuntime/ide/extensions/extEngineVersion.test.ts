/**
 * extEngineVersion.generated 守门测试：
 * 常量须为合法 semver，且依赖产物在场时与 product 产物版本一致，防止手改后漂移。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { HOST_VSCODE_ENGINE_VERSION } from './extEngineVersion.generated';

/** product 产物相对仓库根的路径（扩展宿主内核版本来源） */
const PRODUCT_REL =
	'node_modules/@codingame/monaco-vscode-api/vscode/src/vs/platform/product/common/product.js';

describe('extEngineVersion.generated', () => {
	it('HOST_VSCODE_ENGINE_VERSION 为 x.y.z 形态', () => {
		expect(HOST_VSCODE_ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+/);
	});

	it('依赖产物在场时与 product 产物版本一致', () => {
		const productPath = path.resolve(process.cwd(), PRODUCT_REL);
		if (!existsSync(productPath)) {
			// info 生产安装无该产物时跳过一致性断言
			return;
		}
		const source = readFileSync(productPath, 'utf-8');
		const match = /\bversion:\s*'([^']+)'/.exec(source);
		expect(match?.[1]).toBe(HOST_VSCODE_ENGINE_VERSION);
	});
});
