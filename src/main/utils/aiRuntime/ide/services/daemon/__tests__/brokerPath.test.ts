/**
 * brokerPath 单测 — 守护进程脚本路径解析。
 *
 * 覆盖：开发期指向构建产物；生产期指向打包资源；路径形态随平台；缺失检测。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
	isBrokerScriptPresent,
	resolveBrokerScriptPathIn,
} from '../brokerPath';

describe('resolveBrokerScriptPathIn', () => {
	it('开发期指向构建产物目录', () => {
		const resolved = resolveBrokerScriptPathIn('/repo', false);
		expect(resolved).toBe(path.join('/repo', 'dist-electron', 'daemon', 'brokerEntry.js'));
	});

	it('生产期指向打包资源目录', () => {
		const resolved = resolveBrokerScriptPathIn('/app/resources', true);
		expect(resolved).toBe(path.join('/app/resources', 'daemon', 'brokerEntry.js'));
	});

	it('两种形态的产物文件名一致（仅所在目录不同）', () => {
		const dev = resolveBrokerScriptPathIn('/repo', false);
		const prod = resolveBrokerScriptPathIn('/app/resources', true);
		expect(path.basename(dev)).toBe(path.basename(prod));
	});
});

describe('isBrokerScriptPresent', () => {
	it('文件存在时为真', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-broker-'));
		const file = path.join(dir, 'brokerEntry.js');
		fs.writeFileSync(file, '// test', 'utf8');
		expect(isBrokerScriptPresent(file)).toBe(true);
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('文件缺失时为假', () => {
		expect(isBrokerScriptPresent(path.join(os.tmpdir(), 'yuna-missing-broker.js'))).toBe(false);
	});
});
