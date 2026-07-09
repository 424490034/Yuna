/* eslint-disable no-console */
/**
 * ClawHub Service
 * Manages interactions with the ClawHub CLI for skills management
 */
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { app, shell } from 'electron';
import { getOpenClawConfigDir, ensureDir, getClawHubCliBinPath, getClawHubCliEntryPath, quoteForCmd } from '../utils/paths';

export interface ClawHubSearchParams {
    query: string;
    limit?: number;
}

export interface ClawHubInstallParams {
    slug: string;
    version?: string;
    force?: boolean;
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
     * Install a skill
     */
    async install(params: ClawHubInstallParams): Promise<void> {
        const args = ['install', params.slug];

        if (params.version) {
            args.push('--version', params.version);
        }

        if (params.force) {
            args.push('--force');
        }

        await this.runCommand(args);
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
     */
    async listInstalled(): Promise<ClawHubInstalledSkillResult[]> {
        try {
            const output = await this.runCommand(['list']);
            if (!output || output.includes('No installed skills')) {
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
