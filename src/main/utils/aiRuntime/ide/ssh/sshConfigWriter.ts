/**
 * OpenSSH 客户端配置写回服务。
 *
 * 负责读取 `~/.ssh/config`、按补丁改写并原子落盘，
 * 写完用同一解析链回读目标 Host 的生效指令，确保写回与发现口径一致。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveSshHostConfig } from './sshConfigCore';
import type { SshConfigDirectives } from './sshConfigCore';
import { loadSshConfig } from './sshConfigLoaderCore';
import { removeSshConfigHost, upsertSshConfigHost } from './sshConfigWriterCore';
import type { SshConfigHostPatch } from './sshConfigWriterCore';

/** 写回结果 */
export interface SshConfigWriteResult {
	/** 是否成功 */
	ok: boolean;
	/** 文本是否发生变化 */
	changed: boolean;
	/** 失败原因 */
	error?: string;
	/** 写回后按解析链得到的生效指令 */
	effective?: SshConfigDirectives;
}

/** 写回入参 */
export interface SshConfigWriteParams {
	/** 配置文件绝对路径 */
	configPath: string;
	/** Host 别名 */
	host: string;
	/** 指令补丁（删除场景缺省） */
	patch?: SshConfigHostPatch;
	/** 用户主目录（缺省由配置路径推断） */
	home?: string;
}

/** 默认配置路径 */
export function defaultSshConfigPath(home = os.homedir()): string {
	return path.join(home, '.ssh', 'config');
}

/** 读取配置文本（不存在按空文件处理） */
async function readConfigText(configPath: string): Promise<string> {
	try {
		return await fs.readFile(configPath, 'utf8');
	} catch (error: unknown) {
		if ((error as { code?: string } | null)?.code === 'ENOENT') {
			return '';
		}
		throw error;
	}
}

/** 原子落盘：同目录临时文件写入后重命名，权限收紧到 0600 */
async function writeConfigText(configPath: string, text: string): Promise<void> {
	const dir = path.dirname(configPath);
	await fs.mkdir(dir, { recursive: true, mode: 0o700 });
	const tempPath = `${configPath}.tmp-${process.pid}-${Date.now()}`;
	await fs.writeFile(tempPath, text, { encoding: 'utf8', mode: 0o600 });
	await fs.rename(tempPath, configPath);
}

/** 回读目标 Host 的生效指令 */
function readBackEffective(configPath: string, home: string, host: string): SshConfigDirectives {
	return resolveSshHostConfig(loadSshConfig({ home, includeSystem: false }), host);
}

/** 由配置路径推断主目录（`<home>/.ssh/config`） */
function inferHome(configPath: string): string {
	const configDir = path.dirname(configPath);
	return path.basename(configDir) === '.ssh' ? path.dirname(configDir) : configDir;
}

/**
 * 新增或更新 Host 并落盘。
 * @param params 写回入参
 * @returns 写回结果
 */
export async function upsertSshConfigHostFile(params: SshConfigWriteParams): Promise<SshConfigWriteResult> {
	const { configPath, host, patch = {}, home = inferHome(configPath) } = params;
	try {
		const text = await readConfigText(configPath);
		const result = upsertSshConfigHost(text, host, patch);
		if (result.changed) {
			await writeConfigText(configPath, result.text);
		}
		return { ok: true, changed: result.changed, effective: readBackEffective(configPath, home, host) };
	} catch (error: unknown) {
		return { ok: false, changed: false, error: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * 删除 Host 并落盘。
 * @param params 写回入参
 * @returns 写回结果
 */
export async function removeSshConfigHostFile(params: SshConfigWriteParams): Promise<SshConfigWriteResult> {
	const { configPath, host, home = inferHome(configPath) } = params;
	try {
		const text = await readConfigText(configPath);
		const result = removeSshConfigHost(text, host);
		if (result.changed) {
			await writeConfigText(configPath, result.text);
		}
		return { ok: true, changed: result.changed, effective: readBackEffective(configPath, home, host) };
	} catch (error: unknown) {
		return { ok: false, changed: false, error: error instanceof Error ? error.message : String(error) };
	}
}
