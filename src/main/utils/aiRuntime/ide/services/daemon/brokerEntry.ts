/**
 * brokerEntry — 守护进程入口脚本。
 *
 * 以独立 Node 子进程运行（`ELECTRON_RUN_AS_NODE=1`），脱离应用主进程存活。
 * 启动序列：读环境变量 → 解析作用域 → 获取单实例租约 → 读凭据 → 监听端点。
 * 租约获取失败说明作用域已有守护进程，本进程立即退出。
 */

import fs from 'node:fs';

import { createDaemonServer } from './daemonServer';
import { readOrCreateCredential } from './credentialCore';
import { acquireDaemonLease, releaseDaemonLease } from './leaseCore';
import { resolveDaemonEndpoint, removeEndpointPort, writeEndpointPort } from './endpointCore';
import { createDaemonServer as createServer } from './protocolServer';
import { parseIncomingRequest } from './daemonServer';
import { canonicalProjectDir } from './scopeCore';

/** 项目目录环境变量名 */
const ENV_PROJECT_DIR = 'YUNA_DAEMON_PROJECT_DIR';

/** 运行时目录环境变量名 */
const ENV_RUNTIME_DIR = 'YUNA_DAEMON_RUNTIME_DIR';

/** 用户数据目录环境变量名 */
const ENV_USER_DATA_DIR = 'YUNA_DAEMON_USER_DATA_DIR';

/**
 * 启动守护进程。
 * @returns 启动结果描述
 */
async function main(): Promise<void> {
	const projectDir = process.env[ENV_PROJECT_DIR];
	const runtimeDir = process.env[ENV_RUNTIME_DIR];
	const userDataDir = process.env[ENV_USER_DATA_DIR];
	if (!projectDir || !runtimeDir || !userDataDir) {
		process.stderr.write('daemon broker: missing scope environment\n');
		process.exit(2);
	}
	fs.mkdirSync(runtimeDir, { recursive: true });
	const lease = await acquireDaemonLease(`${runtimeDir}/lease`);
	if (!lease) {
		// info 作用域已有守护进程持有租约：本进程不重复拉起
		process.exit(0);
	}
	const token = await readOrCreateCredential(`${runtimeDir}/token`);
	const endpoint = resolveDaemonEndpoint(runtimeDir);
	const server = createDaemonServer({
		projectDir: canonicalProjectDir(projectDir),
		runtimeDir,
		token,
		log: (message) => process.stderr.write(`[daemon] ${message}\n`),
	});
	const listener = await createServer({
		endpoint,
		onLine: (connection, line) => {
			const request = parseIncomingRequest(line);
			if (!request) {
				connection.send(JSON.stringify({ id: '', ok: false, error: 'malformed request' }));
				return;
			}
			void server
				.handle(request)
				.then((result) => {
					connection.send(JSON.stringify({ id: request.id, ok: true, result }));
				})
				.catch((err: unknown) => {
					connection.send(
						JSON.stringify({
							id: request.id,
							ok: false,
							error: err instanceof Error ? err.message : String(err),
						}),
					);
				});
		},
		onListening: (bound) => {
			if (bound.kind === 'tcp') {
				writeEndpointPort(`${runtimeDir}/port`, bound.port);
			}
			process.stdout.write('daemon broker ready\n');
		},
	});
	const detach = server.attachClient(() => undefined);
	void listener;
	detach();
	const shutdown = async (): Promise<void> => {
		await server.shutdown();
		await listener.close();
		// info 清理端点文件：残留的端口文件会让下一个客户端连到已死的端口
		if (endpoint.kind === 'tcp') {
			removeEndpointPort(endpoint.portFile);
		}
		await releaseDaemonLease(lease);
		process.exit(0);
	};
	process.on('SIGINT', () => {
		void shutdown();
	});
	process.on('SIGTERM', () => {
		void shutdown();
	});
	// info 异常退出也要清理端点文件与租约（否则残留端口指向已死进程）
	const cleanupOnExit = (): void => {
		try {
			if (endpoint.kind === 'tcp') {
				removeEndpointPort(endpoint.portFile);
			}
			fs.rmSync(`${runtimeDir}/lease`, { force: true });
		} catch {
			// info 清理失败不阻塞退出
		}
	};
	process.on('exit', cleanupOnExit);
}

void main();
