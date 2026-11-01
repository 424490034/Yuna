/**
 * mr:// 抓取前的 GitLab host 受信校验（环境令牌外泄防护）。
 *
 * glab 会把 GITLAB_TOKEN / GITLAB_ACCESS_TOKEN / OAUTH_TOKEN 发往它连接的
 * 任意 host，而 config.yml 里的令牌按 host 隔离。因此当环境变量携带
 * GitLab 令牌时，目标 host 必须先被用户显式信任过：
 * - gitlab.com（公共默认实例）
 * - GITLAB_HOST / GITLAB_URI / GL_HOST 指定的默认 host
 * - glab config.yml 的 hosts 键
 * - 会话 cwd 本仓库 git origin 的 host（用户自己的检出）
 * 全部落空则拒绝抓取，并给出可操作的修复指引。
 */
import * as fs from 'node:fs';

import { parse as parseYaml } from 'yaml';

import { resolveGlabConfigPath } from './ideForgeCacheCore';
import { resolveDefaultRepo } from './ideIssuePrUrlCore';

/** glab 读取令牌的环境变量（对它连接的任意 host 生效） */
export const GITLAB_TOKEN_ENV_VARS: readonly string[] = ['GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN'];

/** 声明默认 GitLab host 的环境变量 */
const GITLAB_HOST_ENV_VARS: readonly string[] = ['GITLAB_HOST', 'GITLAB_URI', 'GL_HOST'];

/** 受信检查的注入依赖（测试替身；缺省走进程 env / 配置文件 / git origin） */
export interface MrEnvTokenGuardDeps {
	/** 环境变量表（缺省 process.env） */
	env?: Record<string, string | undefined>;
	/** glab 配置文件路径（缺省按 glab 搜索顺序解析） */
	glabConfigPath?: string;
	/** glab 配置 hosts 键读取（缺省解析 config.yml 的 hosts 段） */
	readGlabConfigHosts?: (configPath: string) => string[];
	/** 本仓库 git origin host 解析（缺省读会话 cwd 的 git origin） */
	resolveOriginHost?: (cwd: string, signal?: AbortSignal) => Promise<string | undefined>;
}

/** 受信检查入参 */
export interface AssertGitlabHostTrustedOptions {
	/** 调用方中止信号 */
	signal?: AbortSignal;
	/** 依赖注入（缺省进程级注入） */
	deps?: MrEnvTokenGuardDeps;
}

/** 测试注入：覆盖守卫依赖（undefined 恢复默认） */
let guardDepsOverride: MrEnvTokenGuardDeps | undefined;

/**
 * 测试用：覆盖或清除守卫依赖注入。
 * @param deps 新依赖；undefined 恢复默认实现
 */
export function setMrEnvTokenGuardDepsForTests(deps?: MrEnvTokenGuardDeps): void {
	guardDepsOverride = deps;
}

/**
 * host 候选归一（补 scheme、取 host、小写）。
 * @param value 原始候选（域名或 URL）
 * @returns 归一 host；无法解析返回 undefined
 */
function normalizeHostCandidate(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	if (!trimmed) return undefined;
	try {
		return new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).host.toLowerCase();
	} catch {
		return undefined;
	}
}

/**
 * 读取 glab config.yml 的 hosts 键名（只取键名，不读取令牌值）。
 * @param configPath 配置文件路径
 * @returns hosts 键列表；缺失/不可解析返回空列表
 */
export function readGlabConfigHostsFromYaml(configPath: string): string[] {
	let raw: string;
	try {
		raw = fs.readFileSync(configPath, 'utf8');
	} catch {
		return [];
	}
	try {
		const parsed = parseYaml(raw) as { hosts?: unknown } | null;
		const hosts = parsed?.hosts;
		if (!hosts || typeof hosts !== 'object' || Array.isArray(hosts)) return [];
		return Object.keys(hosts);
	} catch {
		return [];
	}
}

/**
 * 读会话 cwd 的 git origin host（非点分 host 视为无 GitLab origin）。
 * @param cwd 会话工作区根
 * @param signal 中止信号
 * @returns origin host；不可解析返回 undefined
 */
async function resolveDefaultOriginHost(cwd: string, signal?: AbortSignal): Promise<string | undefined> {
	try {
		const ref = await resolveDefaultRepo(cwd, signal);
		const host = ref.split('/')[0] ?? '';
		return host.includes('.') ? host : undefined;
	} catch (error) {
		if (signal?.aborted) throw error;
		return undefined;
	}
}

/**
 * 校验目标 host 受信后再允许 glab 抓取（无环境令牌时直接放行）。
 * @param host 目标 GitLab host（小写）
 * @param cwd 会话工作区根
 * @param options 信号与依赖注入
 */
export async function assertGitlabHostTrustedForEnvToken(
	host: string,
	cwd: string,
	options?: AssertGitlabHostTrustedOptions,
): Promise<void> {
	const deps = options?.deps ?? guardDepsOverride;
	const env = deps?.env ?? process.env;
	const target = host.trim().toLowerCase();
	// info 无环境令牌时 config.yml 令牌按 host 隔离，不存在外泄面
	if (!GITLAB_TOKEN_ENV_VARS.some((name) => Boolean(env[name]))) return;
	const trusted = new Set<string>(['gitlab.com']);
	for (const name of GITLAB_HOST_ENV_VARS) {
		const normalized = normalizeHostCandidate(env[name]);
		if (normalized) trusted.add(normalized);
	}
	if (trusted.has(target)) return;
	// info 配置读取尽力而为：失败不阻断后续 origin 判定
	const readHosts = deps?.readGlabConfigHosts ?? readGlabConfigHostsFromYaml;
	try {
		const configPath = deps?.glabConfigPath ?? resolveGlabConfigPath(env);
		for (const name of readHosts(configPath)) {
			const normalized = normalizeHostCandidate(name);
			if (normalized) trusted.add(normalized);
		}
	} catch {
		// info 配置不可读按无额外受信 host 处理
	}
	if (trusted.has(target)) return;
	const originHost = await (deps?.resolveOriginHost ?? resolveDefaultOriginHost)(cwd, options?.signal);
	if (originHost && normalizeHostCandidate(originHost) === target) return;
	throw new Error(
		`Refusing to send GitLab token environment variables to ${host}: it is not gitlab.com, GITLAB_HOST, a host in glab's config, or this checkout's GitLab host. Run \`glab auth login --hostname ${host}\` or set GITLAB_HOST to trust it.`,
	);
}
