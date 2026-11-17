/**
 * @jest-environment node
 */
// info 热重载集成测试使用真实文件系统扫描 Cargo.toml，并用替身会话验证协议调用
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspLanguageService } from './lspLanguageService';
import type { LspSessionHandle } from './lspSessionManager';

/** 会话替身：记录请求与通知 */
class FakeSession implements LspSessionHandle {
	/** 运行中标记 */
	running = true;
	/** 收到的通知 */
	readonly notifications: Array<{ method: string; params: unknown }> = [];
	/** 收到的请求 */
	readonly requests: string[] = [];

	/** 会话是否可用 */
	isRunning(): boolean {
		return this.running;
	}

	/** 记录请求 */
	async request<P, R, E>(type: RequestType<P, R, E>, _params: RequestParam<P>): Promise<R> {
		this.requests.push(type.method);
		return undefined as R;
	}

	/** 记录通知 */
	async notify<P>(type: NotificationType<P>, params: RequestParam<P>): Promise<void> {
		this.notifications.push({ method: type.method, params });
	}

	/** 支持拉取诊断 */
	supportsPullDiagnostics(): boolean {
		return true;
	}

	/** 关闭会话 */
	async stop(): Promise<void> {
		this.running = false;
	}
}

/** 会话工厂替身 */
class Factory {
	/** 创建的会话 */
	readonly created: FakeSession[] = [];

	/** 构造会话 */
	readonly start = async (): Promise<LspSessionHandle> => {
		const session = new FakeSession();
		this.created.push(session);
		return session;
	};
}

/** 构造 rust 服务器配置 */
function rustConfig(): ScopedLspServerConfig {
	return {
		command: 'rust-analyzer',
		extensionToLanguage: { '.rs': 'rust' },
		scope: 'builtin',
		source: 'yuna-builtin',
	};
}

describe('LspLanguageService 服务器热重载', () => {
	it('crate 集合变化时重启 rust-analyzer', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-reload-'));
		const factory = new Factory();
		const service = new LspLanguageService({
			resolveServers: async () => ({ rust: rustConfig() }),
			createSession: factory.start,
		});
		try {
			fs.writeFileSync(path.join(root, 'Cargo.toml'), '');
			fs.writeFileSync(path.join(root, 'main.rs'), 'fn main() {}');
			await service.openDocument(root, path.join(root, 'main.rs'), 'fn main() {}');
			fs.mkdirSync(path.join(root, 'crates', 'a'), { recursive: true });
			fs.writeFileSync(path.join(root, 'crates', 'a', 'Cargo.toml'), '');
			const outcome = await service.reloadServer(root, 'rust');
			expect(outcome).toEqual({ serverId: 'rust', action: 'restarted' });
			expect(factory.created).toHaveLength(2);
			expect(factory.created[0]!.isRunning()).toBe(false);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
			await service.stopAll();
		}
	});

	it('crate 集合不变时原地 reloadWorkspace 并重同步文档', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-reload-'));
		const factory = new Factory();
		const service = new LspLanguageService({
			resolveServers: async () => ({ rust: rustConfig() }),
			createSession: factory.start,
		});
		try {
			fs.writeFileSync(path.join(root, 'Cargo.toml'), '');
			fs.writeFileSync(path.join(root, 'main.rs'), 'fn main() {}');
			await service.openDocument(root, path.join(root, 'main.rs'), 'fn main() {}');
			const session = factory.created[0]!;
			session.requests.length = 0;
			session.notifications.length = 0;
			const outcome = await service.reloadServer(root, 'rust');
			expect(outcome).toEqual({ serverId: 'rust', action: 'reloaded' });
			expect(session.requests).toEqual(['rust-analyzer/reloadWorkspace']);
			expect(session.notifications.some((item) => item.method === 'textDocument/didChange')).toBe(true);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
			await service.stopAll();
		}
	});

	it('clangd 通过配置刷新与文档重同步应用设置', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-reload-'));
		const factory = new Factory();
		const config: ScopedLspServerConfig = {
			command: 'clangd',
			extensionToLanguage: { '.c': 'c' },
			scope: 'builtin',
			source: 'yuna-builtin',
			settings: { clangd: { backgroundIndex: true } },
		};
		const service = new LspLanguageService({
			resolveServers: async () => ({ clang: config }),
			createSession: factory.start,
		});
		try {
			fs.writeFileSync(path.join(root, 'main.c'), 'int main(void) { return 0; }');
			await service.openDocument(root, path.join(root, 'main.c'), 'int main(void) { return 0; }');
			const session = factory.created[0]!;
			session.notifications.length = 0;
			const outcome = await service.reloadServer(root, 'clang');
			expect(outcome).toEqual({ serverId: 'clang', action: 'configured' });
			const configure = session.notifications.find((item) => item.method === 'workspace/didChangeConfiguration');
			expect(configure?.params).toEqual({ settings: { clangd: { backgroundIndex: true } } });
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
			await service.stopAll();
		}
	});

	it('未知服务器返回 null', async () => {
		const factory = new Factory();
		const service = new LspLanguageService({
			resolveServers: async () => ({ rust: rustConfig() }),
			createSession: factory.start,
		});
		await expect(service.reloadServer(path.resolve('/ws/none'), 'missing')).resolves.toBeNull();
	});
});
