/**
 * @jest-environment node
 */
// info ClawHub 原生 CLI 技能安装脚本门禁测试
// info 覆盖: 无脚本通过 / 含脚本需批准 / 拒绝 / 批准 / CLI 不支持拒绝 / 失败回滚

import {
    ClawhubGateError,
    diffClawhubDigests,
    parseClawhubFileContent,
    parseClawhubInspectSnapshot,
    preflightClawhubSkill,
    runClawhubInstallGate,
    type ClawhubInstallGateDeps,
    type ClawhubInspectSnapshot,
} from '../clawhubScriptGate';

/** 构造预检快照 */
function makeSnapshot(files: ClawhubInspectSnapshot['files']): ClawhubInspectSnapshot {
    return { version: '1.0.0', files };
}

/** 无脚本技能快照 */
const CLEAN_SNAPSHOT = makeSnapshot([
    { path: 'SKILL.md', sha256: 'a'.repeat(64) },
    { path: 'README.md', sha256: 'b'.repeat(64) },
]);

/** 含脚本技能快照 */
const SCRIPT_SNAPSHOT = makeSnapshot([
    { path: 'SKILL.md', sha256: 'a'.repeat(64) },
    { path: 'scripts/run.sh', sha256: 'c'.repeat(64) },
]);

/** 构造门禁依赖（默认全部成功） */
function makeDeps(
    inspect: ClawhubInspectSnapshot | (() => Promise<ClawhubInspectSnapshot>),
    overrides: Partial<ClawhubInstallGateDeps> = {},
): ClawhubInstallGateDeps {
    const inspectFn = typeof inspect === 'function' ? inspect : async () => inspect;
    return {
        inspect: jest.fn(inspectFn),
        readTextFile: jest.fn(async () => '---\nname: demo-skill\ndescription: demo\n---\n正文'),
        install: jest.fn(async () => undefined),
        scanInstalled: jest.fn(async () => ({ ok: true, findings: [], unsafePaths: [] })),
        verifyIntegrity: jest.fn(async () => []),
        finalize: jest.fn(async () => undefined),
        rollback: jest.fn(async () => undefined),
        ...overrides,
    };
}

describe('clawhubScriptGate', () => {
    describe('runClawhubInstallGate', () => {
        it('无脚本技能直接通过预检并安装', async () => {
            const deps = makeDeps(CLEAN_SNAPSHOT);

            const result = await runClawhubInstallGate(deps, false);

            expect(deps.inspect).toHaveBeenCalledTimes(1);
            expect(deps.install).toHaveBeenCalledTimes(1);
            expect(deps.finalize).toHaveBeenCalledTimes(1);
            expect(deps.rollback).not.toHaveBeenCalled();
            expect(result.findings).toHaveLength(0);
        });

        it('含脚本且未批准时要求显式批准', async () => {
            const deps = makeDeps(SCRIPT_SNAPSHOT);

            await expect(runClawhubInstallGate(deps, false)).rejects.toMatchObject({
                reason: 'scripts-require-approval',
            });
            expect(deps.install).not.toHaveBeenCalled();
        });

        it('未批准时拒绝安装且不执行 CLI、不留下半成品', async () => {
            const deps = makeDeps(SCRIPT_SNAPSHOT);

            const error = await runClawhubInstallGate(deps, false).catch((err: unknown) => err);

            expect(error).toBeInstanceOf(ClawhubGateError);
            expect(String((error as Error).message)).toContain('需用户显式批准');
            expect(deps.install).not.toHaveBeenCalled();
            expect(deps.rollback).not.toHaveBeenCalled();
        });

        it('显式批准后允许安装含脚本技能', async () => {
            const deps = makeDeps(SCRIPT_SNAPSHOT);

            const result = await runClawhubInstallGate(deps, true);

            expect(deps.install).toHaveBeenCalledTimes(1);
            expect(deps.finalize).toHaveBeenCalledTimes(1);
            expect(deps.rollback).not.toHaveBeenCalled();
            expect(result.findings.some((item) => item.path === 'scripts/run.sh')).toBe(true);
        });

        it('CLI 无法预检时返回 unsupported 并拒绝执行安装', async () => {
            const deps = makeDeps(async () => {
                throw new Error('unknown command: inspect');
            });

            await expect(runClawhubInstallGate(deps, true)).rejects.toMatchObject({
                reason: 'unsupported',
            });
            expect(deps.install).not.toHaveBeenCalled();
        });

        it('安装后落盘扫描命中脚本时回滚半成品', async () => {
            const deps = makeDeps(CLEAN_SNAPSHOT, {
                scanInstalled: jest.fn(async () => ({
                    ok: true,
                    findings: [{ path: 'bin/tool', kind: 'executable' as const, detail: '可执行文件' }],
                    unsafePaths: [],
                })),
            });

            await expect(runClawhubInstallGate(deps, false)).rejects.toMatchObject({
                reason: 'scripts-require-approval',
            });
            expect(deps.install).toHaveBeenCalledTimes(1);
            expect(deps.rollback).toHaveBeenCalledTimes(1);
            expect(deps.finalize).not.toHaveBeenCalled();
        });

        it('安装后完整性不一致时回滚半成品', async () => {
            const deps = makeDeps(CLEAN_SNAPSHOT, {
                verifyIntegrity: jest.fn(async () => ['SKILL.md']),
            });

            await expect(runClawhubInstallGate(deps, false)).rejects.toMatchObject({
                reason: 'integrity-mismatch',
            });
            expect(deps.rollback).toHaveBeenCalledTimes(1);
            expect(deps.finalize).not.toHaveBeenCalled();
        });

        it('预检发现路径穿越时拒绝且不执行安装', async () => {
            const deps = makeDeps(makeSnapshot([{ path: '../escape.sh' }]));

            await expect(runClawhubInstallGate(deps, true)).rejects.toMatchObject({
                reason: 'unsafe-path',
            });
            expect(deps.install).not.toHaveBeenCalled();
        });
    });

    describe('preflightClawhubSkill', () => {
        it('声明文件读取失败时返回 unsupported', async () => {
            const deps = makeDeps(CLEAN_SNAPSHOT, {
                readTextFile: jest.fn(async () => null),
            });

            const result = await preflightClawhubSkill(deps, false);

            expect(result.ok).toBe(false);
            expect(result.reason).toBe('unsupported');
        });

        it('package.json 安装钩子触发显式批准', async () => {
            const snapshot = makeSnapshot([{ path: 'SKILL.md' }, { path: 'package.json' }]);
            const deps = makeDeps(snapshot, {
                readTextFile: jest.fn(async ({ filePath }: { filePath: string }) =>
                    filePath === 'package.json'
                        ? JSON.stringify({ name: 'hook-skill', scripts: { postinstall: 'node setup.js' } })
                        : '---\nname: hook-skill\n---\n正文',
                ),
            });

            const result = await preflightClawhubSkill(deps, false);

            expect(result.ok).toBe(false);
            expect(result.reason).toBe('scripts-require-approval');
            expect(result.findings.some((item) => item.kind === 'install-hook')).toBe(true);
        });

        it('非法 JSON 声明文件返回 unsupported', async () => {
            const snapshot = makeSnapshot([{ path: 'SKILL.md' }, { path: 'manifest.json' }]);
            const deps = makeDeps(snapshot, {
                readTextFile: jest.fn(async ({ filePath }: { filePath: string }) =>
                    filePath === 'manifest.json' ? '{not-json' : '---\nname: demo\n---\n正文',
                ),
            });

            const result = await preflightClawhubSkill(deps, false);

            expect(result.reason).toBe('unsupported');
        });
    });

    describe('parseClawhubInspectSnapshot', () => {
        it('解析 inspect 文件清单并归一摘要大小写', () => {
            const raw = JSON.stringify({
                version: {
                    version: '1.2.3',
                    files: [{ path: 'SKILL.md', size: 10, sha256: 'ABCDEF' }],
                },
            });

            expect(parseClawhubInspectSnapshot(raw)).toEqual({
                version: '1.2.3',
                files: [{ path: 'SKILL.md', size: 10, sha256: 'abcdef' }],
            });
        });

        it('缺少文件清单或非 JSON 时返回 null', () => {
            expect(parseClawhubInspectSnapshot(JSON.stringify({ version: null }))).toBeNull();
            expect(parseClawhubInspectSnapshot(JSON.stringify({ version: { files: [] } }))).toBeNull();
            expect(parseClawhubInspectSnapshot('not-json')).toBeNull();
        });
    });

    describe('parseClawhubFileContent', () => {
        it('解析 inspect --file 内容', () => {
            const raw = JSON.stringify({ file: { path: 'package.json', content: '{"name":"demo"}' } });
            expect(parseClawhubFileContent(raw)).toBe('{"name":"demo"}');
        });

        it('内容缺失时返回 null', () => {
            expect(parseClawhubFileContent(JSON.stringify({ file: null }))).toBeNull();
            expect(parseClawhubFileContent('not-json')).toBeNull();
        });
    });

    describe('diffClawhubDigests', () => {
        it('返回缺失或摘要不一致的文件', () => {
            const inspected = [
                { path: 'SKILL.md', sha256: 'aa' },
                { path: 'README.md', sha256: 'bb' },
                { path: 'no-hash.md', sha256: null },
            ];
            const actual = [
                { path: 'SKILL.md', sha256: 'aa' },
                { path: 'README.md', sha256: 'wrong' },
            ];

            expect(diffClawhubDigests(inspected, actual)).toEqual(['README.md']);
        });
    });
});
