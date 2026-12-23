/**
 * relay 可用 target 探测测试（Node 内置 http 桩，无额外依赖）：
 * /json/list 返回 page/tab 视为可驱动；空列表 / 非 page 类型 / HTTP 错误 / 网络异常
 * 分别判定对应不可用原因。
 */
import { createServer, type Server } from 'node:http';
import { probeRelayTargets } from '../browserRelayTargetProbe';

/** 启动返回指定 JSON 的桩服务 */
function startStub(status: number, body: unknown): Promise<{ server: Server; port: number }> {
	return new Promise((resolve) => {
		const server = createServer((_req, res) => {
			res.writeHead(status, { 'content-type': 'application/json' });
			res.end(JSON.stringify(body));
		});
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			resolve({ server, port });
		});
	});
}

/** 启动立即断连的桩服务（模拟网络异常） */
function startBrokenStub(): Promise<{ server: Server; port: number }> {
	return new Promise((resolve) => {
		const server = createServer((_req, res) => {
			res.destroy();
		});
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			resolve({ server, port });
		});
	});
}

describe('probeRelayTargets', () => {
	it('存在 page target 时判定可驱动', async () => {
		const { server, port } = await startStub(200, [
			{ type: 'page', title: 'T1', url: 'https://a.example' },
			{ type: 'iframe', title: 'T2', url: 'https://b.example' },
		]);
		const result = await probeRelayTargets(`http://127.0.0.1:${port}`);
		expect(result.drivable).toBe(true);
		expect(result.hasPageTarget).toBe(true);
		expect(result.count).toBe(2);
		expect(result.reason).toBeUndefined();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it('relay 合成的 tab 类型同样视为可驱动（原生 CDP 可 attach）', async () => {
		const { server, port } = await startStub(200, [
			{ type: 'tab', title: 'remote-app', url: 'https://app.example' },
		]);
		const result = await probeRelayTargets(`http://127.0.0.1:${port}`);
		expect(result.drivable).toBe(true);
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it('空列表判定 no-target（扩展断开/无页面）', async () => {
		const { server, port } = await startStub(200, []);
		const result = await probeRelayTargets(`http://127.0.0.1:${port}`);
		expect(result.drivable).toBe(false);
		expect(result.hasPageTarget).toBe(false);
		expect(result.reason).toBe('no-target');
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it('全部为 service_worker 等不可驱动类型判定 no-target', async () => {
		const { server, port } = await startStub(200, [
			{ type: 'service_worker' },
			{ type: 'background_page' },
		]);
		const result = await probeRelayTargets(`http://127.0.0.1:${port}`);
		expect(result.drivable).toBe(false);
		expect(result.hasPageTarget).toBe(false);
		expect(result.reason).toBe('no-target');
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it('HTTP 500 判定 unreachable', async () => {
		const { server, port } = await startStub(500, {});
		const result = await probeRelayTargets(`http://127.0.0.1:${port}`);
		expect(result.drivable).toBe(false);
		expect(result.hasPageTarget).toBe(false);
		expect(result.reason).toBe('unreachable');
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});

	it('网络异常判定 unreachable（不抛出）', async () => {
		const { server, port } = await startBrokenStub();
		const result = await probeRelayTargets(`http://127.0.0.1:${port}`);
		expect(result.drivable).toBe(false);
		expect(result.hasPageTarget).toBe(false);
		expect(result.reason).toBe('unreachable');
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});
});