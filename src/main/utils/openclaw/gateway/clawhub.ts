/* eslint-disable no-console */
/**
 * ClawHub Service
 * Manages interactions with the ClawHub CLI for skills management
 */
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { app, shell } from 'electron';
import { getOpenClawConfigDir, ensureDir, getClawHubCliBinPath, getClawHubCliEntryPath, quoteForCmd } from '../utils/paths';
import { scanDirectoryArtifacts } from '../../aiRuntime/ide/skills/skillScriptGate';
import { isSafePackageEntryPath } from '../../aiRuntime/ide/skills/skillScriptGateCore';
import {
    diffClawhubDigests,
    isSafeClawhubSlug,
    parseClawhubFileContent,
    parseClawhubInspectSnapshot,
    runClawhubInstallGate,
    type ClawhubDigestEntry,
    type ClawhubInspectEntry,
    type ClawhubInspectSnapshot,
} from './clawhubScriptGate';

export interface ClawHubSearchParams {
    query: string;
    limit?: number;
}

export interface ClawHubInstallParams {
    slug: string;
    version?: string;
    force?: boolean;
    /** 用户已显式批准安装包内脚本/命令/安装钩子 */
    approveScripts?: boolean;
}

export interface ClawHubUninstallParams {
    slug: string;
}

export interface ClawHubSkillResult {
    slug: string;
    name: string;
    description: string;
    version: string;
    author?: string;
    downloads?: number;
    stars?: number;
}

export interface ClawHubInstalledSkillResult {
    slug: string;
    version: string;
    source?: string;
    baseDir?: string;
}

interface ClawHubApiSearchEntry {
    slug?: string;
    displayName?: string;
    summary?: string | null;
    version?: string | null;
    latestVersion?: {
        version?: string | null;
    } | null;
}

interface ClawHubApiSearchResponse {
    results?: ClawHubApiSearchEntry[];
}

interface ClawHubApiListResponse {
    items?: ClawHubApiSearchEntry[];
}

const CLAWHUB_MARKETPLACE_API_BASE_URL = 'https://clawhub.ai';
const CLAWHUB_MARKETPLACE_TIMEOUT_MS = 5_000;

export class ClawHubService {
    /** listInstalled CLI 回退结果的进程级 TTL 缓存（页面启动即调用，避免重复冷启动 Node CLI） */
    private static installedCache: { at: number; results: ClawHubInstalledSkillResult[] } | null = null;
    /** CLI 回退结果缓存时长（毫秒） */
    private static readonly INSTALLED_CACHE_TTL_MS = 60_000;

    private workDir: string;
    private cliPath: string;
    private cliEntryPath: string;
    private useNodeRunner: boolean;
    private ansiRegex: RegExp;

    constructor() {
        // Use the user's OpenClaw config directory (~/.openclaw) for skill management
        // This avoids installing skills into the project's openclaw submodule
        this.workDir = getOpenClawConfigDir();
        ensureDir(this.workDir);

        const binPath = getClawHubCliBinPath();
        const entryPath = getClawHubCliEntryPath();

        this.cliEntryPath = entryPath;
        if (!app.isPackaged && fs.existsSync(binPath)) {
            this.cliPath = binPath;
            this.useNodeRunner = false;
        } else {
            this.cliPath = process.execPath;
            this.useNodeRunner = true;
        }
        const esc = String.fromCharCode(27);
        const csi = String.fromCharCode(155);
        const pattern = `(?:${esc}|${csi})[[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]`;
        this.ansiRegex = new RegExp(pattern, 'g');
    }

    private stripAnsi(line: string): string {
        return line.replace(this.ansiRegex, '').trim();
    }

    private mapMarketplaceEntry(entry: ClawHubApiSearchEntry): ClawHubSkillResult | null {
        const slug = entry.slug?.trim();
        if (!slug) return null;

        const name = entry.displayName?.trim() || slug;
        const description = entry.summary?.trim() || name;
        const version = entry.version?.trim() || entry.latestVersion?.version?.trim() || 'latest';

        return {
            slug,
            name,
            description,
            version,
        };
    }

    private async fetchMarketplaceJson<T>(url: URL): Promise<T> {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), CLAWHUB_MARKETPLACE_TIMEOUT_MS);

        try {
            const response = await fetch(url.toString(), {
                method: 'GET',
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            });

            if (!response.ok) {
                throw new Error(`ClawHub marketplace HTTP ${response.status}`);
            }

            const contentType = response.headers.get('content-type')?.toLowerCase() || '';
            if (!contentType.includes('application/json')) {
                throw new Error(`ClawHub marketplace returned non-JSON content: ${contentType || 'unknown'}`);
            }

            return await response.json() as T;
        } finally {
            clearTimeout(timeout);
        }
    }

    private async searchMarketplaceHttp(params: ClawHubSearchParams): Promise<ClawHubSkillResult[]> {
        const url = new URL('/api/v1/search', CLAWHUB_MARKETPLACE_API_BASE_URL);
        url.searchParams.set('q', params.query);
        if (params.limit) {
            url.searchParams.set('limit', String(params.limit));
        }

        const response = await this.fetchMarketplaceJson<ClawHubApiSearchResponse>(url);
        return (response.results || [])
            .map((entry) => this.mapMarketplaceEntry(entry))
            .filter((entry): entry is ClawHubSkillResult => entry !== null);
    }

    private async exploreMarketplaceHttp(params: { limit?: number } = {}): Promise<ClawHubSkillResult[]> {
        const url = new URL('/api/v1/skills', CLAWHUB_MARKETPLACE_API_BASE_URL);
        if (params.limit) {
            url.searchParams.set('limit', String(params.limit));
        }

        const response = await this.fetchMarketplaceJson<ClawHubApiListResponse>(url);
        return (response.items || [])
            .map((entry) => this.mapMarketplaceEntry(entry))
            .filter((entry): entry is ClawHubSkillResult => entry !== null);
    }

    private extractFrontmatterName(skillManifestPath: string): string | null {
        try {
            const raw = fs.readFileSync(skillManifestPath, 'utf8');
            // Match the first frontmatter block and read `name: ...`
            const frontmatterMatch = raw.match(/^---\s*\n([\s\S]*?)\n---/);
            if (!frontmatterMatch) return null;
            const body = frontmatterMatch[1];
            const nameMatch = body.match(/^\s*name\s*:\s*["']?([^"'\n]+)["']?\s*$/m);
            if (!nameMatch) return null;
            const name = nameMatch[1].trim();
            return name || null;
        } catch {
            return null;
        }
    }

    private resolveSkillDirByManifestName(candidates: string[]): string | null {
        const skillsRoot = path.join(this.workDir, 'skills');
        if (!fs.existsSync(skillsRoot)) return null;

        const wanted = new Set(
            candidates
                .map((v) => v.trim().toLowerCase())
                .filter((v) => v.length > 0),
        );
        if (wanted.size === 0) return null;

        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(skillsRoot, { withFileTypes: true });
        } catch {
            return null;
        }

        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            const skillDir = path.join(skillsRoot, entry.name);
            const skillManifestPath = path.join(skillDir, 'SKILL.md');
            if (!fs.existsSync(skillManifestPath)) continue;

            const frontmatterName = this.extractFrontmatterName(skillManifestPath);
            if (!frontmatterName) continue;
            if (wanted.has(frontmatterName.toLowerCase())) {
                return skillDir;
            }
        }
        return null;
    }

    /**
     * 解析速率限制错误，返回需要等待的秒数
     */
    private parseRateLimitError(stderr: string, stdout: string): number | null {
        const output = stderr || stdout;
        // 匹配 "retry in Xs" 或 "reset in Xs"
        const match = output.match(/(?:retry|reset)\s+in\s+(\d+)s/i);
        if (match) {
            return parseInt(match[1], 10);
        }
        return null;
    }

    /**
     * 延迟指定秒数
     */
    private delay(seconds: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, seconds * 1000));
    }

    /**
     * Run a ClawHub CLI command with retry support for rate limits
     */
    private async runCommandWithRetry(args: string[], maxRetries: number = 3): Promise<string> {
        let lastError: Error | null = null;
        
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                return await this.runCommand(args);
            } catch (error) {
                lastError = error as Error;
                const errorMessage = lastError.message;
                
                // 检查是否是速率限制错误
                if (errorMessage.includes('Rate limit exceeded')) {
                    const waitSeconds = this.parseRateLimitError(errorMessage, '') ?? 2;
                    
                    if (attempt < maxRetries) {
                        console.log(`ClawHub rate limit exceeded, waiting ${waitSeconds}s before retry (${attempt + 1}/${maxRetries})`);
                        await this.delay(waitSeconds + 1);
                        continue;
                    }
                }
                
                // 非速率限制错误或已达到最大重试次数
                throw error;
            }
        }
        
        throw lastError;
    }

    /**
     * Run a ClawHub CLI command
     */
    private async runCommand(args: string[], timeoutMs: number = 60_000): Promise<string> {
        return new Promise((resolve, reject) => {
            if (this.useNodeRunner && !fs.existsSync(this.cliEntryPath)) {
                reject(new Error(`ClawHub CLI entry not found at: ${this.cliEntryPath}`));
                return;
            }

            if (!this.useNodeRunner && !fs.existsSync(this.cliPath)) {
                reject(new Error(`ClawHub CLI not found at: ${this.cliPath}`));
                return;
            }

            const commandArgs = this.useNodeRunner ? [this.cliEntryPath, ...args] : args;
            const displayCommand = [this.cliPath, ...commandArgs].join(' ');
            console.log(`Running ClawHub command: ${displayCommand}`);

            const isWin = process.platform === 'win32';
            const useShell = isWin && !this.useNodeRunner;
            const baseEnv = { ...process.env };
            delete baseEnv.NODE_OPTIONS;
            const env: NodeJS.ProcessEnv = {
                ...baseEnv,
                CI: 'true',
                FORCE_COLOR: '0',
            };
            if (this.useNodeRunner) {
                env.ELECTRON_RUN_AS_NODE = '1';
            }
            const spawnCmd = useShell ? quoteForCmd(this.cliPath) : this.cliPath;
            const spawnArgs = useShell ? commandArgs.map(a => quoteForCmd(a)) : commandArgs;
            const child = spawn(spawnCmd, spawnArgs, {
                cwd: this.workDir,
                shell: useShell,
                env: {
                    ...env,
                    CLAWHUB_WORKDIR: this.workDir,
                },
                windowsHide: true,
            });

            let stdout = '';
            let stderr = '';
            let settled = false;

            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                try {
                    child.kill('SIGKILL');
                } catch {
                    try { child.kill(); } catch { /* ignore */ }
                }
                reject(new Error(`ClawHub command timed out after ${timeoutMs}ms: ${displayCommand}`));
            }, timeoutMs);

            child.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            child.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            child.on('error', (error) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                console.error('ClawHub process error:', error);
                reject(error);
            });

            child.on('close', (code) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (code !== 0 && code !== null) {
                    console.error(`ClawHub command failed with code ${code}`);
                    console.error('Stderr:', stderr);
                    reject(new Error(`Command failed: ${stderr || stdout}`));
                } else {
                    resolve(stdout.trim());
                }
            });
        });
    }

    private async searchWithCli(query: string, limit?: number): Promise<ClawHubSkillResult[]> {
        const args = ['search', query];
        if (limit) {
            args.push('--limit', String(limit));
        }

        const output = await this.runCommandWithRetry(args);
        if (!output || output.includes('No skills found')) {
            return [];
        }

        const lines = output.split('\n').filter(l => l.trim());
        return lines.map(line => {
            const cleanLine = this.stripAnsi(line);
            const match = cleanLine.match(/^(\S+)\s+(.+?)\s+\((\d+\.?\d*)\)$/);
            if (match) {
                const slug = match[1];
                const description = match[2].trim();
                const score = parseFloat(match[3]);

                return {
                    slug,
                    name: slug,
                    version: 'latest',
                    description,
                    downloads: Math.round(score * 100),
                };
            }

            const fallbackMatch = cleanLine.match(/^(\S+)\s+(.+)$/);
            if (fallbackMatch) {
                const slug = fallbackMatch[1];
                const description = fallbackMatch[2].replace(/\((\d+\.?\d*)\)$/, '').trim();

                return {
                    slug,
                    name: slug,
                    version: 'latest',
                    description,
                };
            }
            return null;
        }).filter((s): s is ClawHubSkillResult => s !== null);
    }

    /**
     * 搜索技能，优先使用 ClawHub 官方 API，失败时回退 CLI。
     */
    async search(params: ClawHubSearchParams): Promise<ClawHubSkillResult[]> {
        try {
            const query = params.query?.trim() || '';
            if (!query || query === '*') {
                return this.explore({ limit: params.limit });
            }

            try {
                const httpResults = await this.searchMarketplaceHttp({ ...params, query });
                if (httpResults.length > 0) return httpResults;
                console.warn('ClawHub HTTP search returned no mapped results, falling back to CLI');
            } catch (httpError) {
                console.warn('ClawHub HTTP search failed, falling back to CLI:', httpError);
            }

            return await this.searchWithCli(query, params.limit);
        } catch (error) {
            console.error('ClawHub search error:', error);
            throw error;
        }
    }

    /**
     * 探索技能市场，优先使用官方 API，失败时回退 CLI。
     */
    async explore(params: { limit?: number } = {}): Promise<ClawHubSkillResult[]> {
        try {
            try {
                const httpResults = await this.exploreMarketplaceHttp(params);
                if (httpResults.length > 0) return httpResults;
                console.warn('ClawHub HTTP explore returned no mapped results, falling back to CLI');
            } catch (httpError) {
                console.warn('ClawHub HTTP explore failed, falling back to CLI:', httpError);
            }

            const args = ['explore'];
            if (params.limit) {
                args.push('--limit', String(params.limit));
            }

            const output = await this.runCommandWithRetry(args);
            if (!output) return [];

            const lines = output.split('\n').filter(l => l.trim());
            return lines.map(line => {
                const cleanLine = this.stripAnsi(line);
                const match = cleanLine.match(/^(\S+)\s+v?(\d+\.\S+)\s+(.+? ago|just now|yesterday)\s+(.+)$/i);
                if (!match) return null;

                return {
                    slug: match[1],
                    name: match[1],
                    version: match[2],
                    description: match[4],
                };
            }).filter((s): s is ClawHubSkillResult => s !== null);
        } catch (error) {
            console.error('ClawHub explore error:', error);
            throw error;
        }
    }

    /**
     * 预检远端技能文件清单（不落盘）
     */
    private async inspectSkillFiles(slug: string, version?: string): Promise<ClawhubInspectSnapshot> {
        const args = ['inspect', slug];
        if (version) {
            args.push('--version', version);
        }
        args.push('--files', '--json');
        const output = await this.runCommand(args);
        const snapshot = parseClawhubInspectSnapshot(output);
        if (!snapshot) {
            throw new Error('ClawHub inspect 未返回可解析的文件清单');
        }
        return snapshot;
    }

    /**
     * 读取远端技能包内的文本文件（用于安装钩子预检）
     */
    private async readRemoteFile(
        slug: string,
        snapshot: ClawhubInspectSnapshot,
        filePath: string,
    ): Promise<string | null> {
        const args = ['inspect', slug];
        if (snapshot.version) {
            args.push('--version', snapshot.version);
        }
        args.push('--file', filePath, '--json');
        try {
            const output = await this.runCommand(args);
            return parseClawhubFileContent(output);
        } catch {
            return null;
        }
    }

    /**
     * 计算单个落盘文件 sha256（读取失败返回空串）
     */
    private async hashInstalledFile(skillDir: string, file: ClawhubInspectEntry): Promise<string> {
        if (!isSafePackageEntryPath(file.path)) {
            return '';
        }
        const segments = file.path.replace(/\\/g, '/').split('/');
        try {
            const buffer = await fs.promises.readFile(path.join(skillDir, ...segments));
            return createHash('sha256').update(buffer).digest('hex');
        } catch {
            return '';
        }
    }

    /**
     * 安装后完整性比对：按 registry 提供的 sha256 校验落盘文件
     */
    private async verifyInstalledIntegrity(
        skillDir: string,
        snapshot: ClawhubInspectSnapshot,
    ): Promise<string[]> {
        const actual: ClawhubDigestEntry[] = [];
        for (const file of snapshot.files) {
            if (!file.sha256) {
                continue;
            }
            const actualSha = await this.hashInstalledFile(skillDir, file);
            actual.push({ path: file.path, sha256: actualSha });
        }
        return diffClawhubDigests(snapshot.files, actual);
    }

    /**
     * Install a skill
     */
    async install(params: ClawHubInstallParams): Promise<void> {
        const slug = params.slug?.trim();
        if (!slug || !isSafeClawhubSlug(slug)) {
            throw new Error(`非法技能标识，已拒绝安装：${params.slug ?? ''}`);
        }

        const approveScripts = params.approveScripts === true;
        const skillDir = path.join(this.workDir, 'skills', slug);
        // info 未强制覆盖时保持既有语义：已安装直接拒绝，避免误删旧目录
        if (fs.existsSync(skillDir) && params.force !== true) {
            throw new Error(`Skill already installed: ${slug}`);
        }
        let backupDir: string | null = null;
        let targetTouched = false;

        await runClawhubInstallGate(
            {
                inspect: () => this.inspectSkillFiles(slug, params.version),
                readTextFile: ({ snapshot, filePath }) => this.readRemoteFile(slug, snapshot, filePath),
                install: async (snapshot) => {
                    // info 锁定预检到的版本，避免安装阶段拉到不同版本导致完整性不一致
                    const args = ['install', slug];
                    const targetVersion = params.version ?? snapshot.version;
                    if (targetVersion) {
                        args.push('--version', targetVersion);
                    }
                    if (params.force) {
                        args.push('--force');
                    }
                    // info 覆盖安装前先备份旧目录，失败时回滚恢复
                    if (fs.existsSync(skillDir)) {
                        const backupPath = `${skillDir}.bak-${Date.now()}`;
                        await fs.promises.rename(skillDir, backupPath);
                        backupDir = backupPath;
                    }
                    targetTouched = true;
                    await this.runCommand(args);
                },
                scanInstalled: () => scanDirectoryArtifacts(skillDir),
                verifyIntegrity: (snapshot) => this.verifyInstalledIntegrity(skillDir, snapshot),
                finalize: async () => {
                    if (backupDir) {
                        await fs.promises.rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
                        backupDir = null;
                    }
                    targetTouched = false;
                },
                rollback: async () => {
                    // info 仅在安装动作已开始后清理目标，避免误删未被触碰的旧目录
                    if (targetTouched) {
                        await fs.promises.rm(skillDir, { recursive: true, force: true }).catch(() => undefined);
                    }
                    if (backupDir) {
                        await fs.promises.rename(backupDir, skillDir).catch(() => undefined);
                        backupDir = null;
                    }
                    targetTouched = false;
                },
            },
            approveScripts,
        );
    }

    /**
     * Uninstall a skill
     */
    async uninstall(params: ClawHubUninstallParams): Promise<void> {
        const fsPromises = fs.promises;

        // 1. Delete the skill directory
        const skillDir = path.join(this.workDir, 'skills', params.slug);
        if (fs.existsSync(skillDir)) {
            console.log(`Deleting skill directory: ${skillDir}`);
            await fsPromises.rm(skillDir, { recursive: true, force: true });
        }

        // 2. Remove from lock.json
        const lockFile = path.join(this.workDir, '.clawhub', 'lock.json');
        if (fs.existsSync(lockFile)) {
            try {
                const lockData = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
                if (lockData.skills && lockData.skills[params.slug]) {
                    console.log(`Removing ${params.slug} from lock.json`);
                    delete lockData.skills[params.slug];
                    await fsPromises.writeFile(lockFile, JSON.stringify(lockData, null, 2));
                }
            } catch (err) {
                console.error('Failed to update ClawHub lock file:', err);
            }
        }
    }

    /**
     * List installed skills
     * 优先直读 lock.json（避免每次 spawn ClawHub CLI 冷启动导致列表接口秒级延迟）；
     * lock 缺失/损坏时回退 CLI，并以进程级 TTL 缓存 CLI 结果减少重复冷启动。
     */
    async listInstalled(): Promise<ClawHubInstalledSkillResult[]> {
        // info 直读 lock.json：安装/卸载均写此文件，与 CLI list 输出同数据源
        const lockFile = path.join(this.workDir, '.clawhub', 'lock.json');
        if (fs.existsSync(lockFile)) {
            try {
                const lockData = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as {
                    skills?: Record<string, { version?: string }>;
                };
                if (lockData.skills && typeof lockData.skills === 'object') {
                    return Object.entries(lockData.skills).map(([slug, meta]) => ({
                        slug,
                        version: typeof meta?.version === 'string' ? meta.version : '0.0.0',
                        source: 'openclaw-managed' as const,
                        baseDir: path.join(this.workDir, 'skills', slug),
                    }));
                }
            } catch (err) {
                console.error('Failed to read ClawHub lock file, falling back to CLI:', err);
            }
        }
        // info lock 缺失/损坏：回退 CLI（带进程级 TTL 缓存，避免每次页面启动都冷启动 Node CLI）
        const cached = ClawHubService.installedCache;
        if (cached && Date.now() - cached.at < ClawHubService.INSTALLED_CACHE_TTL_MS) {
            return cached.results;
        }
        try {
            const output = await this.runCommand(['list']);
            if (!output || output.includes('No installed skills')) {
                ClawHubService.installedCache = { at: Date.now(), results: [] };
                return [];
            }

            const lines = output.split('\n').filter(l => l.trim());
            const results: ClawHubInstalledSkillResult[] = [];
            for (const line of lines) {
                const cleanLine = this.stripAnsi(line);
                const match = cleanLine.match(/^(\S+)\s+v?(\d+\.\S+)/);
                if (match) {
                    const slug = match[1];
                    results.push({
                        slug,
                        version: match[2],
                        source: 'openclaw-managed',
                        baseDir: path.join(this.workDir, 'skills', slug),
                    });
                }
            }
            ClawHubService.installedCache = { at: Date.now(), results };
            return results;
        } catch (error) {
            console.error('ClawHub list error:', error);
            return [];
        }
    }

    private resolveSkillDir(skillKeyOrSlug: string, fallbackSlug?: string, preferredBaseDir?: string): string | null {
        const candidates = [skillKeyOrSlug, fallbackSlug]
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            .map(v => v.trim());
        const uniqueCandidates = [...new Set(candidates)];
        if (preferredBaseDir && preferredBaseDir.trim() && fs.existsSync(preferredBaseDir.trim())) {
            return preferredBaseDir.trim();
        }
        const directSkillDir = uniqueCandidates
            .map((id) => path.join(this.workDir, 'skills', id))
            .find((dir) => fs.existsSync(dir));
        return directSkillDir || this.resolveSkillDirByManifestName(uniqueCandidates);
    }

    /**
     * Open skill README/manual in default editor
     */
    async openSkillReadme(skillKeyOrSlug: string, fallbackSlug?: string, preferredBaseDir?: string): Promise<boolean> {
        const skillDir = this.resolveSkillDir(skillKeyOrSlug, fallbackSlug, preferredBaseDir);

        // Try to find documentation file
        const possibleFiles = ['SKILL.md', 'README.md', 'skill.md', 'readme.md'];
        let targetFile = '';

        if (skillDir) {
            for (const file of possibleFiles) {
                const filePath = path.join(skillDir, file);
                if (fs.existsSync(filePath)) {
                    targetFile = filePath;
                    break;
                }
            }
        }

        if (!targetFile) {
            // If no md file, just open the directory
            if (skillDir) {
                targetFile = skillDir;
            } else {
                throw new Error('Skill directory not found');
            }
        }

        try {
            // Open file with default application
            await shell.openPath(targetFile);
            return true;
        } catch (error) {
            console.error('Failed to open skill readme:', error);
            throw error;
        }
    }

    /**
     * Open skill path in file explorer
     */
    async openSkillPath(skillKeyOrSlug: string, fallbackSlug?: string, preferredBaseDir?: string): Promise<boolean> {
        const skillDir = this.resolveSkillDir(skillKeyOrSlug, fallbackSlug, preferredBaseDir);
        if (!skillDir) {
            throw new Error('Skill directory not found');
        }
        const openResult = await shell.openPath(skillDir);
        if (openResult) {
            throw new Error(openResult);
        }
        return true;
    }
}
