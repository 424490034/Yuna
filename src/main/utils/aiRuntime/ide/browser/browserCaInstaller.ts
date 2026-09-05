/**
 * 抓包 CA 证书系统安装器（纯服务层）。
 *
 * 跨平台安装/卸载本地抓包根证书到系统信任存储：
 * Windows（certutil）、macOS（security）、Linux（update-ca-certificates）；
 * 用户级安装失败时不静默提权，避免出现意外的双重 UAC 弹窗。
 */

import { exec } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { platform } from 'node:os';

// 安装结果
export type CaInstallResult = { ok: true } | { ok: false; error: string };
// 安装范围：当前用户 / 整机
export type CaInstallScope = 'user' | 'machine';

// CA 证书友好名称（安装检测与卸载时使用）
const YUAN_CA_FRIENDLY_NAME = 'Yuan IDE Local Capture Root';
// Linux 系统 CA 证书目标路径
const YUAN_LINUX_DEST = '/usr/local/share/ca-certificates/yuan-ide-capture-ca.crt';

// 命令执行结果
type ExecResult = { stdout: string; stderr: string; code: number | null };

// 执行命令并返回 stdout；失败时以 stderr 或错误消息 reject
function execPromise(cmd: string, timeoutMs = 30_000): Promise<string> {
	return new Promise((resolve, reject) => {
		exec(cmd, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
			if (err) {
				const msg = stderr?.toString().trim() || err.message;
				reject(new Error(msg));
				return;
			}
			resolve((stdout ?? '').toString());
		});
	});
}

// 执行命令并完整收集 stdout/stderr/退出码（不抛错）
function execCapture(cmd: string, timeoutMs = 30_000): Promise<ExecResult> {
	return new Promise((resolve) => {
		exec(cmd, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
			resolve({
				stdout: (stdout ?? '').toString(),
				stderr: (stderr ?? '').toString(),
				code: err && typeof (err as NodeJS.ErrnoException).code === 'number' ? ((err as NodeJS.ErrnoException).code as unknown as number) : err ? 1 : 0,
			});
		});
	});
}

// 转义并包裹 cmd 命令行参数
function quoteCmdArg(value: string): string {
	return `"${value.replace(/"/g, '""')}"`;
}

// 规范化 SHA-1 指纹（仅保留十六进制并大写）
function normalizeSha1(raw: string): string {
	return raw.replace(/[^0-9a-f]/gi, '').toUpperCase();
}

// 从 PEM 证书文件计算 SHA-1 指纹；失败返回 null
function readPemSha1(certPath: string | undefined): string | null {
	if (!certPath) {
		return null;
	}
	try {
		const raw = readFileSync(certPath);
		const text = raw.toString('utf8');
		const match = /-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/.exec(text);
		const body = (match?.[1] ?? text).replace(/[^A-Za-z0-9+/=]/g, '');
		if (!body) {
			return null;
		}
		return createHash('sha1').update(Buffer.from(body, 'base64')).digest('hex').toUpperCase();
	} catch {
		return null;
	}
}

// 以管理员权限执行命令（不静默降级，失败直接抛错）
async function sudoExec(cmd: string): Promise<void> {
	const sudo = (await import('@vscode/sudo-prompt')) as typeof import('@vscode/sudo-prompt');
	await new Promise<void>((resolve, reject) => {
		sudo.exec(cmd, { name: 'Yuan IDE' }, (err?: Error, _stdout?: string | Buffer, stderr?: string | Buffer) => {
			if (err) {
				const message = (stderr ? stderr.toString().trim() : '') || err.message;
				reject(new Error(message));
				return;
			}
			resolve();
		});
	});
}

// 检查证书 ID 是否存在于 Windows 证书存储
async function isWindowsCertIdInStore(scope: CaInstallScope, certId: string): Promise<boolean> {
	const flag = scope === 'user' ? '-user ' : '';
	const result = await execCapture(`certutil ${flag}-store Root ${certId}`.replace(/\s+/g, ' '));
	return result.code === 0;
}

// 检查证书指纹是否存在于 Windows 证书存储
async function isWindowsThumbprintInStore(scope: CaInstallScope, thumbprint: string): Promise<boolean> {
	const result = await execCapture(`certutil ${scope === 'user' ? '-user ' : ''}-store Root ${thumbprint}`.replace(/\s+/g, ' '));
	return result.code === 0 && normalizeSha1(result.stdout).includes(thumbprint);
}

// 按友好名称检查 Windows 证书存储
async function isNamedWindowsCertInStore(scope: CaInstallScope): Promise<boolean> {
	const result = await execCapture(
		`certutil ${scope === 'user' ? '-user ' : ''}-store Root ${quoteCmdArg(YUAN_CA_FRIENDLY_NAME)}`.replace(/\s+/g, ' ')
	);
	return result.stdout.includes(YUAN_CA_FRIENDLY_NAME);
}

// 检查 Windows 是否已安装 CA（先按指纹、再按名称）
async function isInstalledWindows(certPath?: string): Promise<boolean> {
	const thumbprint = readPemSha1(certPath);
	if (thumbprint) {
		if (await isWindowsThumbprintInStore('user', thumbprint)) {
			return true;
		}
		return await isWindowsThumbprintInStore('machine', thumbprint);
	}
	if (await isNamedWindowsCertInStore('user')) {
		return true;
	}
	return await isNamedWindowsCertInStore('machine');
}

// 在 Windows 安装 CA（用户级弹标准信任确认；整机级走提权）
async function installWindows(certPath: string, scope: CaInstallScope): Promise<void> {
	if (await isInstalledWindows(certPath)) {
		return;
	}
	if (scope === 'user') {
		// 用户级安装：Windows 会弹出标准的"是否信任此 CA？"确认框。
		// 用户拒绝或命令失败时直接暴露错误 —— 不静默升级为 UAC 整机安装（避免意外的双重弹窗）。
		await execPromise(`certutil -user -addstore Root ${quoteCmdArg(certPath)}`);
		return;
	}
	await sudoExec(`certutil -addstore Root ${quoteCmdArg(certPath)}`);
}

// 在 Windows 卸载 CA
async function uninstallWindows(certPath: string | undefined, scope: CaInstallScope): Promise<void> {
	const certId = readPemSha1(certPath) ?? quoteCmdArg(YUAN_CA_FRIENDLY_NAME);
	if (scope === 'user') {
		if (!(await isWindowsCertIdInStore('user', certId))) {
			return;
		}
		await execPromise(`certutil -user -delstore Root ${certId}`);
		return;
	}
	if (!(await isWindowsCertIdInStore('machine', certId))) {
		return;
	}
	await sudoExec(`certutil -delstore Root ${certId}`);
}

// 检查 macOS 是否已安装 CA（先查系统钥匙串，再回退用户钥匙串）
async function isInstalledMacOS(): Promise<boolean> {
	try {
		const out = await execPromise(
			`security find-certificate -c "${YUAN_CA_FRIENDLY_NAME}" /Library/Keychains/System.keychain`
		);
		return out.includes(YUAN_CA_FRIENDLY_NAME);
	} catch {
		// 回退到用户钥匙串
		try {
			const out = await execPromise(`security find-certificate -c "${YUAN_CA_FRIENDLY_NAME}"`);
			return out.includes(YUAN_CA_FRIENDLY_NAME);
		} catch {
			return false;
		}
	}
}

// 在 macOS 安装 CA（用户级写登录钥匙串；整机级走提权写系统钥匙串）
async function installMacOS(certPath: string, scope: CaInstallScope): Promise<void> {
	if (scope === 'user') {
		// 无需 sudo 写入登录钥匙串；信任设置仍需用户在系统安全界面确认，绝不静默提权。
		await execPromise(
			`security add-trusted-cert -r trustRoot -k "$HOME/Library/Keychains/login.keychain-db" "${certPath}"`
		);
		return;
	}
	await sudoExec(
		`security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "${certPath}"`
	);
}

// 在 macOS 卸载 CA
async function uninstallMacOS(certPath: string, scope: CaInstallScope): Promise<void> {
	if (scope === 'user') {
		await execPromise(`security remove-trusted-cert "${certPath}"`).catch(() => {
			/* 证书不存在不算错误 */
		});
		return;
	}
	await sudoExec(`security remove-trusted-cert -d "${certPath}"`);
}

// 检查 Linux 是否已安装 CA（按目标路径存在性判断）
async function isInstalledLinux(): Promise<boolean> {
	return existsSync(YUAN_LINUX_DEST);
}

// 在 Linux 安装 CA（仅支持整机信任，忽略安装范围）
async function installLinux(certPath: string, _scope: CaInstallScope): Promise<void> {
	await sudoExec(`cp "${certPath}" "${YUAN_LINUX_DEST}" && update-ca-certificates`);
}

// 在 Linux 卸载 CA
async function uninstallLinux(_scope: CaInstallScope): Promise<void> {
	if (!existsSync(YUAN_LINUX_DEST)) {
		return;
	}
	await sudoExec(`rm -f "${YUAN_LINUX_DEST}" && update-ca-certificates --fresh`);
}

// CA 安装器统一入口
export const CaInstaller = {
	// 检查 CA 是否已按平台安装
	async isInstalled(certPath?: string): Promise<boolean> {
		const os = platform();
		if (os === 'win32') {
			return await isInstalledWindows(certPath);
		}
		if (os === 'darwin') {
			return await isInstalledMacOS();
		}
		return await isInstalledLinux();
	},

	// 按平台安装 CA
	async install(certPath: string, scope: CaInstallScope = 'user'): Promise<CaInstallResult> {
		try {
			const os = platform();
			if (os === 'win32') {
				await installWindows(certPath, scope);
			} else if (os === 'darwin') {
				await installMacOS(certPath, scope);
			} else {
				await installLinux(certPath, scope);
			}
			return { ok: true };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : String(err) };
		}
	},

	// 按平台卸载 CA
	async uninstall(certPath: string, scope: CaInstallScope = 'user'): Promise<CaInstallResult> {
		try {
			const os = platform();
			if (os === 'win32') {
				await uninstallWindows(certPath, scope);
			} else if (os === 'darwin') {
				await uninstallMacOS(certPath, scope);
			} else {
				await uninstallLinux(scope);
			}
			return { ok: true };
		} catch (err) {
			return { ok: false, error: err instanceof Error ? err.message : String(err) };
		}
	},
};
