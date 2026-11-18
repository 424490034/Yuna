/**
 * 本地 SSH 协议服务器夹具：用 ssh2 起真实 SSH 服务（公钥/密码认证、exec、SFTP）。
 *
 * 仅用于验收：不提供生产级权限模型，SFTP 根目录限定在临时目录内。
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
	Server,
	utils,
	type Attributes,
	type Connection,
	type FileEntry,
	type SFTPWrapper,
} from 'ssh2';

// info 内部 SFTP 协议常量（ssh2 未在根入口导出）
const nodeRequire = createRequire(__filename);
const SftpProtocol = nodeRequire('ssh2/lib/protocol/SFTP.js') as {
	STATUS_CODE: { OK: number; EOF: number; NO_SUCH_FILE: number; FAILURE: number };
};

/** 启动参数 */
export interface LocalSshServerOptions {
	/** SFTP 根目录（未提供时创建临时目录） */
	rootDir?: string;
}

/** 服务器句柄 */
export interface LocalSshServerHandle {
	/** 监听端口 */
	port: number;
	/** SFTP 根目录 */
	rootDir: string;
	/** 客户端私钥路径 */
	privateKeyPath: string;
	/** 收到的执行命令 */
	readonly executedCommands: string[];
	/** 关闭服务器与全部连接 */
	close: () => Promise<void>;
}

/** SFTP 会话状态 */
interface SftpHandle {
	/** 文件句柄 */
	fd?: number;
	/** 目录待发送条目 */
	dirEntries?: string[];
	/** 目录绝对路径 */
	dirRoot?: string;
}

/** 打开标志位 */
const OPEN_READ = 0x00000001;
const OPEN_WRITE = 0x00000002;
const OPEN_APPEND = 0x00000004;
const OPEN_CREAT = 0x00000008;
const OPEN_TRUNC = 0x00000010;

/** 把 SFTP 打开标志翻译为 Node 文件标志 */
function nodeOpenFlags(pflags: number): string {
	if ((pflags & OPEN_APPEND) !== 0) {
		return (pflags & OPEN_CREAT) !== 0 ? 'a' : 'a';
	}
	if ((pflags & OPEN_WRITE) !== 0 && (pflags & OPEN_READ) !== 0) {
		return (pflags & OPEN_CREAT) !== 0 ? 'w+' : 'r+';
	}
	if ((pflags & OPEN_WRITE) !== 0) {
		if ((pflags & OPEN_CREAT) !== 0) {
			return (pflags & OPEN_TRUNC) !== 0 ? 'w' : 'a';
		}
		return 'r+';
	}
	return 'r';
}

/** 构造 SFTP 属性 */
function attrsOf(stats: fs.Stats): Attributes {
	return {
		mode: stats.mode,
		uid: stats.uid,
		gid: stats.gid,
		size: stats.size,
		atime: Math.floor(stats.atimeMs / 1000),
		mtime: Math.floor(stats.mtimeMs / 1000),
	};
}

/**
 * 启动本地 SSH 服务器。
 * @param options 根目录与 SFTP 开关
 * @returns 服务器句柄
 */
export async function startLocalSshServer(
	options: LocalSshServerOptions = {},
): Promise<LocalSshServerHandle> {
	const rootDir = options.rootDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-l12-ssh-'));
	fs.mkdirSync(rootDir, { recursive: true });
	// info 客户端密钥与主机密钥：主机密钥用 RSA，Windows OpenSSH 对其兼容性最好
	const clientKeys = utils.generateKeyPairSync('ed25519');
	const privateKeyPath = path.join(rootDir, 'id_ed25519');
	fs.writeFileSync(privateKeyPath, clientKeys.private, { mode: 0o600 });
	const parsedPublicKey = utils.parseKey(clientKeys.public);
	if (parsedPublicKey instanceof Error) {
		throw parsedPublicKey;
	}
	const expectedPublicKey = parsedPublicKey.getPublicSSH();
	const hostKey = utils.generateKeyPairSync('rsa', { bits: 2048 }).private;
	const handles = new Map<string, SftpHandle>();
	const connections = new Set<Connection>();
	const executedCommands: string[] = [];
	let handleSeed = 0;
	/** 把远端路径映射到受限根目录 */
	const resolveRemotePath = (remotePath: string): string => {
		const cleaned = path.normalize(remotePath).replace(/^[A-Za-z]:/, '').replace(/^[/\\]+/, '');
		const resolved = path.resolve(rootDir, cleaned);
		const relative = path.relative(rootDir, resolved);
		if (relative.startsWith('..') || path.isAbsolute(relative)) {
			return rootDir;
		}
		return resolved;
	};
	/** 新建句柄 id */
	const nextHandle = (prefix: string): Buffer => {
		handleSeed += 1;
		const handle = Buffer.from(`${prefix}${handleSeed}`);
		return handle;
	};
	/** 注册 SFTP 请求处理器 */
	const attachSftp = (sftp: SFTPWrapper): void => {
		/** 成功状态 */
		const ok = (id: number): void => sftp.status(id, SftpProtocol.STATUS_CODE.OK);
		/** 失败状态 */
		const fail = (id: number, code = SftpProtocol.STATUS_CODE.FAILURE): void => sftp.status(id, code);
		/** 失败兜底 */
		const noFile = SftpProtocol.STATUS_CODE.NO_SUCH_FILE;
		sftp.on('REALPATH', (id: number, remotePath: string) => {
			const absPath = resolveRemotePath(remotePath);
			sftp.name(id, [
				{
					filename: absPath,
					longname: absPath,
					attrs: { mode: 0, uid: 0, gid: 0, size: 0, atime: 0, mtime: 0 },
				},
			]);
		});
		sftp.on('STAT', (id: number, remotePath: string) => {
			try {
				sftp.attrs(id, attrsOf(fs.statSync(resolveRemotePath(remotePath))));
			} catch {
				fail(id, noFile);
			}
		});
		sftp.on('LSTAT', (id: number, remotePath: string) => {
			try {
				sftp.attrs(id, attrsOf(fs.lstatSync(resolveRemotePath(remotePath))));
			} catch {
				fail(id, noFile);
			}
		});
		sftp.on('FSTAT', (id: number, handle: Buffer) => {
			const entry = handles.get(handle.toString());
			if (entry?.fd === undefined) {
				fail(id);
				return;
			}
			try {
				sftp.attrs(id, attrsOf(fs.fstatSync(entry.fd)));
			} catch {
				fail(id);
			}
		});
		sftp.on('OPEN', (id: number, remotePath: string, pflags: number) => {
			try {
				const fd = fs.openSync(resolveRemotePath(remotePath), nodeOpenFlags(pflags));
				const handle = nextHandle('f');
				handles.set(handle.toString(), { fd });
				sftp.handle(id, handle);
			} catch {
				fail(id, noFile);
			}
		});
		sftp.on('READ', (id: number, handle: Buffer, offset: number, length: number) => {
			const entry = handles.get(handle.toString());
			if (entry?.fd === undefined) {
				fail(id);
				return;
			}
			try {
				const buffer = Buffer.alloc(length);
				const read = fs.readSync(entry.fd, buffer, 0, length, offset);
				if (read === 0) {
					sftp.status(id, SftpProtocol.STATUS_CODE.EOF);
					return;
				}
				sftp.data(id, buffer.subarray(0, read));
			} catch {
				fail(id);
			}
		});
		sftp.on('WRITE', (id: number, handle: Buffer, offset: number, data: Buffer) => {
			const entry = handles.get(handle.toString());
			if (entry?.fd === undefined) {
				fail(id);
				return;
			}
			try {
				fs.writeSync(entry.fd, data, 0, data.length, offset);
				ok(id);
			} catch {
				fail(id);
			}
		});
		sftp.on('CLOSE', (id: number, handle: Buffer) => {
			const entry = handles.get(handle.toString());
			try {
				if (entry?.fd !== undefined) {
					fs.closeSync(entry.fd);
				}
			} catch {
				// info 关闭失败不阻断协议应答
			}
			handles.delete(handle.toString());
			ok(id);
		});
		sftp.on('OPENDIR', (id: number, remotePath: string) => {
			try {
				const dirRoot = resolveRemotePath(remotePath);
				const entries = fs.readdirSync(dirRoot);
				const handle = nextHandle('d');
				handles.set(handle.toString(), { dirEntries: entries, dirRoot });
				sftp.handle(id, handle);
			} catch {
				fail(id, noFile);
			}
		});
		sftp.on('READDIR', (id: number, handle: Buffer) => {
			const entry = handles.get(handle.toString());
			if (!entry?.dirEntries || !entry.dirRoot) {
				fail(id);
				return;
			}
			if (entry.dirEntries.length === 0) {
				sftp.status(id, SftpProtocol.STATUS_CODE.EOF);
				return;
			}
			const names: FileEntry[] = entry.dirEntries.splice(0, 32).map((name) => {
				const full = path.join(entry.dirRoot as string, name);
				return { filename: name, longname: name, attrs: attrsOf(fs.lstatSync(full)) };
			});
			sftp.name(id, names);
		});
		sftp.on('MKDIR', (id: number, remotePath: string) => {
			try {
				fs.mkdirSync(resolveRemotePath(remotePath), { recursive: true });
				ok(id);
			} catch {
				fail(id);
			}
		});
		sftp.on('REMOVE', (id: number, remotePath: string) => {
			try {
				fs.unlinkSync(resolveRemotePath(remotePath));
				ok(id);
			} catch {
				fail(id);
			}
		});
		sftp.on('RENAME', (id: number, fromPath: string, toPath: string) => {
			try {
				fs.renameSync(resolveRemotePath(fromPath), resolveRemotePath(toPath));
				ok(id);
			} catch {
				fail(id);
			}
		});
		sftp.on('SETSTAT', (id: number) => ok(id));
	};

	const server = new Server(
		{
			hostKeys: [hostKey],
			algorithms: { serverHostKey: ['rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa'] },
		},
		(client: Connection) => {
			connections.add(client);
			client.on('authentication', (context) => {
				if (context.method === 'publickey') {
					const matches =
						context.key.data.length === expectedPublicKey.length &&
						context.key.data.equals(expectedPublicKey);
					if (matches) {
						context.accept();
						return;
					}
					context.reject();
					return;
				}
				if (context.method === 'password' && context.password === 'yuna-test') {
					context.accept();
					return;
				}
				if (context.method === 'none') {
					context.reject(['publickey', 'password']);
					return;
				}
				context.reject();
			});
			client.on('ready', () => {
				client.on('session', (accept) => {
					const session = accept();
					session.on('exec', (acceptExec, _reject, info) => {
						executedCommands.push(info.command);
						const stream = acceptExec();
						stream.write(`EXEC:${info.command}\n`);
						stream.exit(0);
						stream.end();
					});
					session.on('sftp', (acceptSftp) => {
						attachSftp(acceptSftp());
					});
				});
				// info 跳板转发：把 direct-tcpip 目标连接接入本地套接字
				client.on('tcpip', (acceptTcpip, rejectTcpip, info) => {
					const upstream = net.connect(info.destPort, info.destIP, () => {
						const channel = acceptTcpip();
						channel.pipe(upstream).pipe(channel);
					});
					upstream.on('error', () => rejectTcpip());
				});
			});
			client.on('error', () => undefined);
		},
	);
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => resolve());
	});
	const address = server.address();
	const port = typeof address === 'object' && address ? address.port : 0;
	return {
		port,
		rootDir,
		privateKeyPath,
		executedCommands,
		close: async () => {
			for (const connection of connections) {
				try {
					connection.end();
				} catch {
					// info 连接已关闭时忽略
				}
			}
			connections.clear();
			await new Promise<void>((resolve) => server.close(() => resolve()));
		},
	};
}
