/**
 * SFTP 跳板隧道接线单测（真实参数装配 + 隧道流交给 SFTP 客户端）
 *
 * @jest-environment node
 */

/** 记录 connect 配置的 SFTP 客户端替身 */
const connectConfigs: Array<Record<string, unknown>> = [];

jest.mock('ssh2-sftp-client', () => ({
	__esModule: true,
	default: jest.fn().mockImplementation(() => ({
		connect: jest.fn(async (config: Record<string, unknown>) => {
			connectConfigs.push(config);
		}),
		cwd: jest.fn().mockResolvedValue('/home/tester'),
		end: jest.fn().mockResolvedValue(undefined),
		on: jest.fn(),
	})),
}));

jest.mock('electron', () => ({
	shell: { openPath: jest.fn().mockResolvedValue('') },
}));

jest.mock('ssh2/lib/protocol/constants', () => ({
	SUPPORTED_CIPHER: ['aes256-gcm@openssh.com'],
	SUPPORTED_COMPRESSION: ['none'],
	SUPPORTED_KEX: ['curve25519-sha256'],
	SUPPORTED_MAC: ['hmac-sha2-256'],
	SUPPORTED_SERVER_HOST_KEY: ['ssh-ed25519'],
}));

jest.mock('../terminalProfileSecrets', () => ({
	getTerminalProfilePassword: () => 'test-password',
}));

// info 固定 ssh_config 无跳板/代理，跳板只来自 Profile 显式配置
jest.mock('../../ssh/sshConfigLoaderCore', () => ({
	resolveSshHostDirectives: jest.fn(() => undefined),
}));

const tunnelChildren: Array<{ kill: jest.Mock }> = [];

jest.mock('node:child_process', () => {
	const { PassThrough } = jest.requireActual('node:stream') as typeof import('node:stream');
	return {
		spawn: jest.fn(() => {
			const child = {
				stdin: new PassThrough(),
				stdout: new PassThrough(),
				stderr: new PassThrough(),
				kill: jest.fn(),
				on: jest.fn(),
				once: jest.fn(),
			};
			tunnelChildren.push(child);
			return child;
		}),
	};
});

import { spawn } from 'node:child_process';
import { closeTerminalSftpConnection, openTerminalSftpConnection } from '../terminalSftpService';
import type { TerminalSftpProfileSnapshot } from '../terminalSftpService';
import { spawnSshTunnel, stopSshTunnel } from '../terminalSftpTunnel';

/** 带跳板的 SSH Profile */
const PROFILE: TerminalSftpProfileSnapshot = {
	id: 'jump-profile',
	kind: 'ssh',
	sshHost: 'app.example',
	sshPort: 22,
	sshUser: 'tester',
	sshAuthMode: 'password',
	sshJumpHost: 'deploy@bastion.example',
};

describe('terminalSftpService 跳板隧道', () => {
	beforeEach(() => {
		connectConfigs.length = 0;
		tunnelChildren.length = 0;
		(spawn as jest.Mock).mockClear();
	});

	it('跳板配置生成 ssh -W 隧道并把 stdio 流交给 SFTP 客户端', async () => {
		const opened = await openTerminalSftpConnection(PROFILE);
		expect(opened.ok).toBe(true);
		expect(spawn).toHaveBeenCalledWith(
			'ssh',
			['-W', 'app.example:22', '-o', 'BatchMode=yes', 'deploy@bastion.example'],
			expect.objectContaining({ shell: false })
		);
		expect(connectConfigs[0]?.sock).toBeDefined();
		expect(connectConfigs[0]?.host).toBe('app.example');
		expect(connectConfigs[0]?.port).toBe(22);
		if (opened.ok) {
			await closeTerminalSftpConnection(opened.connectionId);
		}
		expect(tunnelChildren[0]!.kill).toHaveBeenCalled();
	});

	it('跳板值非法时拒绝连接且不建隧道', async () => {
		const opened = await openTerminalSftpConnection({ ...PROFILE, sshJumpHost: 'bad host' });
		expect(opened.ok).toBe(false);
		expect(spawn).not.toHaveBeenCalled();
	});
});

describe('spawnSshTunnel 有界分片写入', () => {
	beforeEach(() => {
		tunnelChildren.length = 0;
		(spawn as jest.Mock).mockClear();
	});

	it('大 payload 经有界队列按序分片送达子进程 stdin', async () => {
		const tunnel = spawnSshTunnel({ kind: 'command', command: 'ssh', args: [], shell: false });
		expect(tunnel).not.toBeNull();
		if (!tunnel) {
			return;
		}
		const received: Buffer[] = [];
		tunnel.child.stdin!.on('data', (chunk: Buffer) => received.push(Buffer.from(chunk)));
		// info 超过单帧上限的 payload：由发送队列切片后按序写入
		const payload = Buffer.alloc(64 * 1024 + 10, 7);
		await new Promise<void>((resolve) => {
			tunnel.sock.write(payload, () => resolve());
		});
		await tunnel.sender.drained();
		await new Promise<void>((resolve) => setImmediate(resolve));
		expect(received.length).toBeGreaterThanOrEqual(2);
		expect(Buffer.concat(received).equals(payload)).toBe(true);
		expect(tunnel.sender.queuedFrames).toBe(0);
		stopSshTunnel(tunnel);
	});
});
