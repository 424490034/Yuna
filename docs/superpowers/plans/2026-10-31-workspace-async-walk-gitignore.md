# 工作区枚举异步化 + gitignore 级联 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将主进程 legacy 工作区枚举三处同步 IO 迁移到 `walkWorkspace` 异步体系，并为 walker 枚举/`openclawGrep`/`openclawGlob`/`searchInFiles` 接入嵌套 `.gitignore` 级联忽略。

**Architecture:** 新增中立层 `gitignoreCascadeCore`（`ignore@7` 封装、按目录懒加载、根→深逐层裁决）；`walkWorkspace` 增加可选 `gitignore` 级联（缺省行为不变）；`workspaceContextCore` 三处同步 IO 改走 `walkWorkspace` + `runCachedScanAsync`（1s 缓存语义保留），整条调用链 async 化（编译器强制 `await`）；三个 legacy 搜索工具各自接入级联。

**Tech Stack:** TypeScript（Electron 主进程）、jest、`ignore@^7.0.5`、既有 `walkWorkspace`/`FsScanCache`。

**Spec:** `docs/superpowers/specs/2026-10-31-workspace-async-walk-gitignore-design.md`

## Global Constraints

- 禁止 `any`；禁止内联样式；注释全中文且位于代码前一行；**注释溯源禁令**（禁 omp/对齐/参照/参考 等溯源词，`pnpm run rules:check` 机械校验）
- 单函数入参 >3 须改对象入参；新文件尽量 ≤250 行（`workspaceContextCore.ts` 为存量超限，避免显著加长）
- **任务级 commit 已获用户授权**（2026-10-31 确认）：每任务完成以任务为单位提交，格式 `type(scope): 中文描述`，仅本地 `vite` 分支、**严禁推送**；每次提交只 `git add` 本任务涉及文件（工作区存在大量无关未提交改动，禁止 `git add -A`）；任务完成标志 = 提交 + 测试绿 + 对应门禁过
- 验证命令（均须正常退出）：
  - 测试：`pnpm test -- --testPathPattern "<pattern>"`（注意 jest 29 参数为单数 `testPathPattern`）
  - 类型：`pnpm run typecheck:changed`
  - Lint：`node node_modules/eslint/bin/eslint.js <改动文件>`
  - 注释/规则：`pnpm run rules:check`
- `ignore` 实例构造**不收 pattern 数组**，必须 `ignore().add(content)`；判定用 `ig.test(path)` → `{ ignored, unignored }`

## File Structure

| 文件 | 动作 | 职责 |
|---|---|---|
| `package.json` / `pnpm-lock.yaml` | 修改（pnpm 自动） | 声明 `ignore@^7.0.5`（用户已授权 lock 更新） |
| `src/main/utils/gitignoreCascadeCore.ts` | 新建 | 级联判定模块（Io 注入 + fs 默认 Io） |
| `src/main/utils/__tests__/gitignoreCascadeCore.test.ts` | 新建 | 级联单测（内存 Io） |
| `src/main/utils/aiRuntime/ide/chat/fsScanCacheCore.ts` | 修改 | `FsWalkOptions.respectGitignore` 键位 + `runCachedScanAsync` |
| `src/main/utils/aiRuntime/ide/chat/__tests__/fsScanCacheCore.test.ts` | 修改 | 键分区/异步缓存测试 |
| `src/main/utils/aiRuntime/ide/chat/workspaceWalkCore.ts` | 修改 | `WalkRunOptions.gitignore` 可选字段 + 目录/文件判定 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/workspaceWalkCore.test.ts` | 修改 | fake cascade 短路测试 |
| `src/main/utils/aiRuntime/ide/chat/workspaceContextCore.ts` | 修改 | 三处 IO 异步化、localWalkIo、调用链 async、gitignore 接入 |
| `src/main/utils/aiRuntime/ide/chat/ideChatService.ts` | 修改 | 3 个 await 点（:15914/:6034/collectMultiRoot async） |
| `src/main/utils/aiRuntime/ide/__tests__/workspaceGitignoreEnum.test.ts` | 新建 | 枚举/结构化计数 gitignore 集成测试 |
| `src/main/utils/ai/tools/openclaw/grep/tool.ts` + `__tests__/gitignore.test.ts` | 修改/新建 | grep 级联 |
| `src/main/utils/ai/tools/openclaw/glob/tool.ts` + `__tests__/limit.test.ts` | 修改 | `globby gitignore: true` |
| `src/main/utils/ai/tools/basics/searchInFiles.ts` + `__tests__/searchInFiles.test.ts` | 修改 | 搜索级联 + 入参对象化 |
| 5 个既有测试文件（见 Task 5） | 修改 | async/await 适配 |

---

### Task 1: 依赖落库与 API 冒烟

**Files:**
- Modify: `package.json`（pnpm 写入）、`pnpm-lock.yaml`（pnpm 自动更新，禁止手工编辑）

**Interfaces:**
- Produces: `ignore@^7.0.5` 可被 `import ignore from 'ignore'` 引入（Task 2 消费）

- [ ] **Step 1: 安装依赖**

Run: `pnpm add ignore@^7.0.5`
Expected: 成功退出；`package.json` dependencies 出现 `"ignore": "^7.0.5"`

- [ ] **Step 2: CJS/API 冒烟**

Run:
```powershell
node -e "const ig=require('ignore');const i=ig().add('*.log\n!keep.log');console.log(typeof ig, i.ignores('a.log'), i.ignores('keep.log'), JSON.stringify(i.test('a.log')))"
```
Expected: 三个语义令牌 `function` / `true` / `false` 与 JSON 主体 `{"ignored":true,"unignored":false}` 必须命中；ignore v7 的 `test()` 允许尾缀 `rule` 元字段（如 `,"rule":{"pattern":"*.log",...}`）（2026-10-31 控制器裁决：v7 返回结构含命中规则元信息属预期，非功能性偏差；其余不符须停止并报告）

---

### Task 2: gitignoreCascadeCore 级联模块（TDD）

**Files:**
- Create: `src/main/utils/gitignoreCascadeCore.ts`
- Test: `src/main/utils/__tests__/gitignoreCascadeCore.test.ts`

**Interfaces:**
- Produces:
  - `interface GitignoreIo { readFile(absPath: string): Promise<string | null> }`
  - `interface GitignoreCascade { isIgnored(relPath: string, isDir: boolean): Promise<boolean> }`
  - `const fsGitignoreIo: GitignoreIo`
  - `function createGitignoreCascade(root: string, io: GitignoreIo): GitignoreCascade`
- Consumes: `ignore@^7`（`ignore().add()` / `ig.test()`）

- [ ] **Step 1: 写失败测试**

```ts
import { createGitignoreCascade, type GitignoreIo } from '../gitignoreCascadeCore';

/** 内存 Io：按绝对路径键返回预置内容 */
function memoryIo(files: Record<string, string>): GitignoreIo {
  return {
    readFile: async (absPath) => files[absPath] ?? null,
  };
}

describe('gitignoreCascadeCore 嵌套 .gitignore 级联', () => {
  it('根级模式忽略文件与目录；否定模式同层恢复', async () => {
    const cascade = createGitignoreCascade(
      '/ws',
      memoryIo({ '/ws/.gitignore': '*.log\n!keep.log\nbuild/\n' }),
    );
    expect(await cascade.isIgnored('a.log', false)).toBe(true);
    expect(await cascade.isIgnored('keep.log', false)).toBe(false);
    expect(await cascade.isIgnored('build', true)).toBe(true);
    expect(await cascade.isIgnored('src/a.ts', false)).toBe(false);
  });

  it('嵌套 .gitignore 仅作用于自身子树，深层否定可推翻浅层', async () => {
    const cascade = createGitignoreCascade(
      '/ws',
      memoryIo({
        '/ws/.gitignore': '*.tmp',
        '/ws/sub/.gitignore': 'secret.txt\n!important.tmp',
      }),
    );
    expect(await cascade.isIgnored('sub/secret.txt', false)).toBe(true);
    expect(await cascade.isIgnored('sub/ok.ts', false)).toBe(false);
    expect(await cascade.isIgnored('sub/x.tmp', false)).toBe(true);
    // info 深层否定推翻浅层忽略（根 'sub' 目录未被排除的前提下）
    expect(await cascade.isIgnored('sub/important.tmp', false)).toBe(false);
    expect(await cascade.isIgnored('secret.txt', false)).toBe(false);
  });

  it('无 .gitignore（读取 null）时全部放行且不重复读取', async () => {
    let reads = 0;
    const io: GitignoreIo = {
      readFile: async () => {
        reads += 1;
        return null;
      },
    };
    const cascade = createGitignoreCascade('/ws', io);
    expect(await cascade.isIgnored('a/b.ts', false)).toBe(false);
    expect(await cascade.isIgnored('a/c.ts', false)).toBe(false);
    // info 根与 a 两层各读一次（懒加载 + 缓存）
    expect(reads).toBe(2);
  });

  it('反斜杠与 ./ 前缀归一后判定', async () => {
    const cascade = createGitignoreCascade('/ws', memoryIo({ '/ws/.gitignore': 'skip/' }));
    expect(await cascade.isIgnored('sub\\skip', true)).toBe(true);
    expect(await cascade.isIgnored('./skip', true)).toBe(true);
    expect(await cascade.isIgnored('', true)).toBe(false);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- --testPathPattern "gitignoreCascadeCore"`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 最小实现**

```ts
/**
 * gitignoreCascadeCore — 嵌套 .gitignore 级联忽略判定。
 * 按目录懒加载 .gitignore（每目录一个 ignore 实例 + 内容缓存），
 * 沿「根 → 深」逐层用各层模式裁决（深层 unignored 推翻浅层 ignored）；
 * 目录条目以尾 '/' 参与匹配；判定 IO 经适配层注入（测试用内存实现）。
 */

import { readFile } from 'node:fs/promises';

import ignore from 'ignore';

/** .gitignore 读取适配层（null = 不存在/不可读） */
export interface GitignoreIo {
  /** 读取绝对路径文件内容（utf-8）；失败返回 null */
  readFile(absPath: string): Promise<string | null>;
}

/** 级联忽略判定器 */
export interface GitignoreCascade {
  /**
   * 判定相对根的路径是否被忽略。
   * @param relPath 相对根的路径（正斜杠/反斜杠均可）
   * @param isDir 目标是否为目录（目录按尾 '/' 匹配）
   */
  isIgnored(relPath: string, isDir: boolean): Promise<boolean>;
}

/** 默认 fs 读取实现（生产消费方共用；测试注入内存实现） */
export const fsGitignoreIo: GitignoreIo = {
  async readFile(absPath) {
    try {
      return await readFile(absPath, 'utf-8');
    } catch {
      return null;
    }
  },
};

/** ignore 实例类型（ignore 包工厂返回值） */
type IgnoreInstance = ReturnType<typeof ignore>;

/**
 * 创建级联判定器。
 * @param root 判定根绝对路径（relPath 均相对它）
 * @param io .gitignore 读取适配层
 */
export function createGitignoreCascade(root: string, io: GitignoreIo): GitignoreCascade {
  const normalizedRoot = root.replace(/\\/g, '/').replace(/\/+$/, '');
  // info 每目录 ignore 实例缓存（key=目录相对根路径，根为 ''；null=该层无 .gitignore）
  const matchers = new Map<string, IgnoreInstance | null>();

  /** 懒加载指定目录的 .gitignore 实例 */
  async function matcherFor(dirRel: string): Promise<IgnoreInstance | null> {
    const cached = matchers.get(dirRel);
    if (cached !== undefined) {
      return cached;
    }
    const abs = dirRel ? `${normalizedRoot}/${dirRel}/.gitignore` : `${normalizedRoot}/.gitignore`;
    const content = await io.readFile(abs);
    let instance: IgnoreInstance | null = null;
    if (content !== null) {
      // info 构造器不收 pattern 数组，必须经 add 注入
      instance = ignore().add(content);
    }
    matchers.set(dirRel, instance);
    return instance;
  }

  return {
    async isIgnored(relPath, isDir) {
      const rel = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
      if (rel === '' || rel === '.') {
        return false;
      }
      const segments = rel.split('/');
      // info 层级链：根 '' → 条目父目录（条目自身目录的 .gitignore 不作用于条目）
      const dirs: string[] = [''];
      for (let i = 0; i < segments.length - 1; i += 1) {
        dirs.push(segments.slice(0, i + 1).join('/'));
      }
      // info 根→深逐层裁决：ignored 置真、unignored 推翻为假、无意见保持原判
      let verdict = false;
      for (const dirRel of dirs) {
        const instance = await matcherFor(dirRel);
        if (!instance) {
          continue;
        }
        const sub = dirRel === '' ? rel : rel.slice(dirRel.length + 1);
        const probe = isDir ? `${sub}/` : sub;
        const result = instance.test(probe);
        if (result.ignored) {
          verdict = true;
        }
        if (result.unignored) {
          verdict = false;
        }
      }
      return verdict;
    },
  };
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- --testPathPattern "gitignoreCascadeCore"`
Expected: PASS（4 用例）

> 注：若 `import ignore from 'ignore'` 类型报错，改为 `import ignore = require('ignore')` 不被 ESM 配置接受时，用 `import { default as ignore } from 'ignore'` 并以 `typecheck:changed` 为准。

---

### Task 3: fsScanCacheCore — 键位与异步扫描（TDD）

**Files:**
- Modify: `src/main/utils/aiRuntime/ide/chat/fsScanCacheCore.ts`（`FsWalkOptions` :12-21、`computeFsScanCacheKey` :72-81、末尾追加 `runCachedScanAsync`）
- Test: `src/main/utils/aiRuntime/ide/chat/__tests__/fsScanCacheCore.test.ts`

**Interfaces:**
- Produces:
  - `FsWalkOptions.respectGitignore?: boolean`（缺省视为 false，参与缓存键）
  - `runCachedScanAsync(cache, root, options, scan: => Promise<string[]>, policy?): Promise<string[]>`
- Consumes: 既有 `FsScanCache`

- [ ] **Step 1: 写失败测试**（追加到既有测试文件）

```ts
describe('FsWalkOptions.respectGitignore 键分区', () => {
  it('gitignore 开关不同的扫描不共享缓存', () => {
    expect(computeFsScanCacheKey('/ws', baseOptions)).toBe(
      computeFsScanCacheKey('/ws', { ...baseOptions, respectGitignore: false }),
    );
    expect(computeFsScanCacheKey('/ws', baseOptions)).not.toBe(
      computeFsScanCacheKey('/ws', { ...baseOptions, respectGitignore: true }),
    );
  });
});

describe('runCachedScanAsync 异步扫描缓存', () => {
  it('未命中执行异步扫描并写缓存；命中不再执行', async () => {
    const cache = new FsScanCache();
    const scan = jest.fn(async () => ['a.ts']);
    const first = await runCachedScanAsync(cache, '/ws', baseOptions, scan);
    const second = await runCachedScanAsync(cache, '/ws', baseOptions, scan);
    expect(first).toEqual(['a.ts']);
    expect(second).toEqual(['a.ts']);
    expect(scan).toHaveBeenCalledTimes(1);
  });

  it('空结果且缓存年龄达标时未缓存重跑', async () => {
    let now = 1000;
    const cache = new FsScanCache(DEFAULT_FS_SCAN_CACHE_POLICY, () => now);
    const scan = jest.fn(async () => []);
    await runCachedScanAsync(cache, '/ws', baseOptions, scan);
    now += DEFAULT_FS_SCAN_CACHE_POLICY.emptyRecheckMs + 1;
    await runCachedScanAsync(cache, '/ws', baseOptions, scan);
    expect(scan).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- --testPathPattern "fsScanCacheCore"`
Expected: FAIL（`respectGitignore` 未分区 / `runCachedScanAsync` 不存在）

- [ ] **Step 3: 实现**

`FsWalkOptions` 追加：
```ts
  /** 是否按 .gitignore 级联过滤（参与键分区；缺省 false） */
  respectGitignore?: boolean;
```
`computeFsScanCacheKey` 数组在 `String(options.followLinks)` 后插入：
```ts
    String(options.respectGitignore === true),
```
文件末尾追加：
```ts
/**
 * 带缓存的异步扫描执行：语义与 runCachedScan 一致（命中回副本、空结果年龄达标重跑、
 * 未命中执行后写缓存），仅扫描函数为异步。
 * @param cache 缓存实例
 * @param root 扫描根
 * @param options 遍历选项
 * @param scan 异步扫描函数（root/options → 相对路径列表）
 * @param policy 缓存策略（默认缺省策略）
 */
export async function runCachedScanAsync(
  cache: FsScanCache,
  root: string,
  options: FsWalkOptions,
  scan: (root: string, options: FsWalkOptions) => Promise<string[]>,
  policy: FsScanCachePolicy = DEFAULT_FS_SCAN_CACHE_POLICY,
): Promise<string[]> {
  const lookup = cache.lookup(root, options);
  if (lookup.hit) {
    const recheckMs = policy.emptyRecheckMs;
    if (recheckMs > 0 && lookup.entries.length === 0 && lookup.ageMs >= recheckMs) {
      return scan(root, options);
    }
    return lookup.entries;
  }
  const entries = await scan(root, options);
  cache.store(root, options, entries);
  return entries;
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- --testPathPattern "fsScanCacheCore"`
Expected: PASS（含既有用例）

---

### Task 4: walkWorkspace — gitignore 可选字段（TDD）

**Files:**
- Modify: `src/main/utils/aiRuntime/ide/chat/workspaceWalkCore.ts`（`WalkRunOptions` :50-57、`walkWorkspace` 目录入队 :132-137、文件 push :138-143）
- Test: `src/main/utils/aiRuntime/ide/chat/__tests__/workspaceWalkCore.test.ts`

**Interfaces:**
- Consumes: `GitignoreCascade`（`../../../gitignoreCascadeCore`，type-only import）
- Produces: `WalkRunOptions.gitignore?: GitignoreCascade`（缺省 undefined 行为逐字节不变）

- [ ] **Step 1: 写失败测试**（追加；沿用该文件既有内存 WalkIo 构造方式）

```ts
describe('walkWorkspace gitignore 级联短路', () => {
  it('被忽略目录整棵跳过、被忽略文件不入结果、未配置时行为不变', async () => {
    // info 内存树：根含 a.ts、skip.log、skipme/（目录）、sub/b.ts
    const io = makeMemoryIo({
      '': [
        { name: 'a.ts', isDirectory: false, isFile: true, isSymbolicLink: false },
        { name: 'skip.log', isDirectory: false, isFile: true, isSymbolicLink: false },
        { name: 'skipme', isDirectory: true, isFile: false, isSymbolicLink: false },
        { name: 'sub', isDirectory: true, isFile: false, isSymbolicLink: false },
      ],
      skipme: [{ name: 'deep.ts', isDirectory: false, isFile: true, isSymbolicLink: false }],
      sub: [{ name: 'b.ts', isDirectory: false, isFile: true, isSymbolicLink: false }],
    });
    const cascade = {
      isIgnored: async (rel: string) => rel === 'skip.log' || rel === 'skipme',
    };
    const options = {
      includeDotDirs: false,
      ignoreDirs: [],
      maxFiles: Number.POSITIVE_INFINITY,
      followLinks: 'never' as const,
      detail: 'minimal' as const,
      order: 'path' as const,
    };
    const withGitignore = await walkWorkspace('/ws', { ...options, gitignore: cascade }, io);
    const rels = withGitignore.map((e) => e.rel);
    expect(rels).toContain('a.ts');
    expect(rels).toContain('sub/b.ts');
    expect(rels).not.toContain('skip.log');
    expect(rels).not.toContain('skipme/deep.ts');

    const without = await walkWorkspace('/ws', options, io);
    expect(without.map((e) => e.rel)).toEqual(
      expect.arrayContaining(['skip.log', 'skipme/deep.ts']),
    );
  });
});
```
> 若该测试文件的内存 Io 构造助手命名不同，按既有助手（`WalkIo` 注入）适配内存树数据，断言保持不变。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- --testPathPattern "workspaceWalkCore"`
Expected: FAIL（`gitignore` 选项类型不接受 / 忽略未生效）

- [ ] **Step 3: 实现**

类型导入（文件头）：
```ts
import type { GitignoreCascade } from '../../../gitignoreCascadeCore';
```
`WalkRunOptions` 追加：
```ts
  /** .gitignore 级联（可选；缺省不启用，行为不变） */
  gitignore?: GitignoreCascade;
```
目录分支（`if (entry.isSymbolicLink && ...) continue;` 之后、`queue.push(rel);` 之前）插入：
```ts
          // info gitignore 级联：目录被忽略则整棵短路（不入队不下钻）
          if (options.gitignore && (await options.gitignore.isIgnored(rel, true))) {
            continue;
          }
```
文件分支（`if (files.length >= options.maxFiles) { break; }` 之后、`files.push` 之前）插入：
```ts
          // info gitignore 级联：文件被忽略不计入结果（也不占配额）
          if (options.gitignore && (await options.gitignore.isIgnored(rel, false))) {
            continue;
          }
```

- [ ] **Step 4: 跑测试确认通过（含既有全部用例）**

Run: `pnpm test -- --testPathPattern "workspaceWalkCore|workspaceFileIndexService"`
Expected: PASS（缺省路径零回归）

---

### Task 5: workspaceContextCore 异步化 + 调用链（gitignore 关）

**Files:**
- Modify: `src/main/utils/aiRuntime/ide/chat/workspaceContextCore.ts`
  - 头部 import（:10 附近）：`runCachedScan` → `runCachedScanAsync`；新增 `walkWorkspace`/`WalkIo`/`WalkRunOptions`
  - `expandUserTextWithWorkspaceFiles` :145-216 → async
  - `countFilesUnderDir` :298-317 → async 走 walkWorkspace
  - `buildStructuredRefBlock` :351 → async
  - `expandStructuredUserRefsWithWorkspaceFiles` :435-493 → async
  - `cloneMessagesWithExpandedLastUser` :738-764 → async
  - `listWorkspaceRelativeFiles` :559-615 → async 走 walkWorkspace + runCachedScanAsync（`respectGitignore: false`）
- Modify: `src/main/utils/aiRuntime/ide/chat/ideChatService.ts`（:5000/5006/5012、:6034、:15914）
- Test（await 适配）：
  - `src/main/utils/aiRuntime/ide/__tests__/workspaceToolsCore.test.ts`（:193/:200）
  - `src/main/utils/aiRuntime/ide/__tests__/workspaceTodoPeerSkills.test.ts`（:57）
  - `src/main/utils/aiRuntime/ide/chat/__tests__/workspaceContextCore.test.ts`（:84/:92/:98/:105）
  - `src/main/utils/aiRuntime/ide/chat/__tests__/workspaceStructuredRefsCore.test.ts`（:211/:221/:238）
  - `src/main/utils/aiRuntime/ide/chat/__tests__/terminalSnapshotInjection.test.ts`（:74）

**Interfaces:**
- Consumes: Task 3 `runCachedScanAsync`/`respectGitignore`、Task 4 `walkWorkspace`
- Produces（后续任务与调用方依赖的签名）：
  - `listWorkspaceRelativeFiles(root, maxFiles?, opts?): Promise<string[]>`
  - `expandUserTextWithWorkspaceFiles(text, workspaceRoot, knownFiles?): Promise<string>`
  - `cloneMessagesWithExpandedLastUser<T>(messages, workspaceRoot?, knownFiles?, referenceRoots?): Promise<T[]>`
  - `expandStructuredUserRefsWithWorkspaceFiles(text, parts, folders): Promise<string>`

- [ ] **Step 1: workspaceContextCore 加 localWalkIo 与异步 walker**

在 `workspaceScanCache` 定义（:542）附近追加：

```ts
/** 本地文件系统 WalkIo（枚举/计数共用；gitignore 读取经级联自带 IO） */
const localWalkIo: WalkIo = {
  async readdir(dir) {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    return entries.map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
      isSymbolicLink: entry.isSymbolicLink(),
    }));
  },
  async stat(target) {
    const stats = await fs.promises.stat(target);
    return { mtimeMs: stats.mtimeMs, size: stats.size, isFile: stats.isFile() };
  },
  join: (...parts) => path.join(...parts),
};
```

- [ ] **Step 2: listWorkspaceRelativeFiles 改 async（替换 :559-615 整个函数体）**

```ts
/**
 * 列举工作区相对路径（忽略 node_modules/.git/dist 等噪音目录，上限 maxFiles 文件）。
 * 结果经共享缓存（键含完整遍历选项）复用；空结果在缓存年龄达标时未缓存重跑一次。
 * 异步实现走 walkWorkspace（BFS、波内并发 readdir），IO 不再阻塞主进程。
 * @param opts includeDotDirs 时纳入点开头目录；ignoreDirs 覆盖默认忽略集
 * @param maxFiles 枚举配额上限；传 Infinity 全量枚举
 */
export async function listWorkspaceRelativeFiles(
  root: string,
  maxFiles = 5000,
  opts?: { includeDotDirs?: boolean; ignoreDirs?: string[] },
): Promise<string[]> {
  const skipDirs = new Set(opts?.ignoreDirs ?? DEFAULT_WORKSPACE_SKIP_DIRS);
  const walkOptions: FsWalkOptions = {
    includeDotDirs: Boolean(opts?.includeDotDirs),
    ignoreDirs: [...skipDirs],
    maxFiles,
    followLinks: false,
    respectGitignore: false,
  };
  return runCachedScanAsync(
    workspaceScanCache,
    root,
    walkOptions,
    async (scanRoot, scanOptions) => {
      // info order=path：层内字典序保证确定性（浅层优先的 BFS 截断语义）
      const entries = await walkWorkspace(
        scanRoot,
        {
          includeDotDirs: scanOptions.includeDotDirs,
          ignoreDirs: scanOptions.ignoreDirs,
          maxFiles: scanOptions.maxFiles,
          followLinks: 'never',
          detail: 'minimal',
          order: 'path',
        },
        localWalkIo,
      );
      return entries.filter((entry) => entry.type === 'file').map((entry) => entry.rel);
    },
  );
}
```
删除原同步 `walk` 闭包实现；import 块同步替换（`runCachedScan` 不再被本文件使用）。

- [ ] **Step 3: countFilesUnderDir / buildStructuredRefBlock / expandStructured / expandUserText / cloneMessages 改 async**

`countFilesUnderDir`（:298-317）整体替换：
```ts
/** 递归统计目录下文件数（结构化目录引用提示用；跳过噪音目录，仅计数不读内容） */
async function countFilesUnderDir(absDir: string): Promise<number> {
  const entries = await walkWorkspace(
    absDir,
    {
      includeDotDirs: false,
      ignoreDirs: [...STRUCTURED_SKIP_DIRS],
      maxFiles: Number.POSITIVE_INFINITY,
      followLinks: 'never',
      detail: 'minimal',
      order: 'unordered',
    },
    localWalkIo,
  );
  return entries.reduce((count, entry) => count + (entry.type === 'file' ? 1 : 0), 0);
}
```
`buildStructuredRefBlock`：签名改 `async function buildStructuredRefBlock(...): Promise<string | null>`；体内 `fs.statSync(full)` → `await fs.promises.stat(full)`、`countFilesUnderDir(full)` → `await countFilesUnderDir(full)`、`fs.readFileSync(full)` → `await fs.promises.readFile(full)`（try/catch 结构保持）。
`expandStructuredUserRefsWithWorkspaceFiles`：签名改 `async ... : Promise<string>`；:481 改 `const block = await buildStructuredRefBlock(full, label, isDir, lineRange);`。
`expandUserTextWithWorkspaceFiles`：签名改 `async ... : Promise<string>`；:157 `known = await listWorkspaceRelativeFiles(workspaceRoot, Infinity);`（try/catch 内 await 语义不变）；:184 `const stat = await fs.promises.stat(full);`；:188 `const buf = await fs.promises.readFile(full);`。
`cloneMessagesWithExpandedLastUser`：签名改 `async ... : Promise<T[]>`；:751-758 内容表达式：
```ts
      const content =
        parts.length > 0
          ? await expandStructuredUserRefsWithWorkspaceFiles(
              current.content,
              parts,
              buildStructuredWorkspaceFolders(workspaceRoot, referenceRoots),
            )
          : await expandUserTextWithWorkspaceFiles(current.content, workspaceRoot, knownFiles);
```

- [ ] **Step 4: ideChatService 三处调用点**

1. `collectMultiRootCandidateGroups`（:5000）签名改 `async function ... : Promise<string[][]>`；体内 :5006/:5012 两处 `listWorkspaceRelativeFiles(...)` 前加 `await`。
2. :6034 `const candidateGroups = await collectMultiRootCandidateGroups(workspaceRoot, referenceRoots);`
3. :15914 `const expandedHistory = await cloneMessagesWithExpandedLastUser(...)`

- [ ] **Step 5: 类型检查定位漏改点**

Run: `pnpm run typecheck:changed`
Expected: 若报出其他未 `await` 的调用点（含测试文件），逐一补 `await` 并把 `it(...)` 回调改 `async`；直至退出码 0

- [ ] **Step 6: 五个测试文件 await 适配**

- `workspaceToolsCore.test.ts`：:181 `it` 改 `async`，:193/:200 加 `await`
- `workspaceTodoPeerSkills.test.ts`：:48 `it` 改 `async`，:57 加 `await`
- `workspaceContextCore.test.ts`：:83/:91/:97/:103 四个 `it` 改 `async`，四处调用加 `await`
- `workspaceStructuredRefsCore.test.ts`：:210/:220/:237 三个 `it` 改 `async`，三处 `cloneMessagesWithExpandedLastUser` 加 `await`
- `terminalSnapshotInjection.test.ts`：:64 `it` 改 `async`，:74 加 `await`

- [ ] **Step 7: 跑受影响测试**

Run: `pnpm test -- --testPathPattern "workspaceToolsCore|workspaceTodoPeerSkills|workspaceContextCore|workspaceStructuredRefsCore|terminalSnapshotInjection|fsScanCacheCore"`
Expected: PASS。其中 `listWorkspaceRelativeFiles 枚举顺序与配额语义` 用例预期**直接通过**（BFS `order=path` 下根级文件仍在首波收集、`aaa` 先于 `zdir` 入队，与旧 DFS 断言等价）；若 FAIL，报告实际输出再议，禁止擅自改语义断言。

---

### Task 6: 枚举与结构化计数接 gitignore（开）

**Files:**
- Modify: `src/main/utils/aiRuntime/ide/chat/workspaceContextCore.ts`（`listWorkspaceRelativeFiles` 内 `respectGitignore: false` → `true` 并挂级联；`countFilesUnderDir` 挂级联）
- Test: `src/main/utils/aiRuntime/ide/__tests__/workspaceGitignoreEnum.test.ts`（新建）

**Interfaces:**
- Consumes: `createGitignoreCascade`/`fsGitignoreIo`（Task 2）
- Produces: 枚举结果不含被忽略文件；结构化目录计数不含被忽略文件

- [ ] **Step 1: 写失败测试**

```ts
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  buildStructuredWorkspaceFolders,
  expandStructuredUserRefsWithWorkspaceFiles,
  listWorkspaceRelativeFiles,
} from '../chat/workspaceContextCore';

/** 临时工作区（测试结束清理） */
let root = '';

describe('工作区枚举 .gitignore 级联', () => {
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-gitignore-'));
    await fs.writeFile(path.join(root, '.gitignore'), '*.log\n!keep.log\nbuild/\n', 'utf-8');
    await fs.mkdir(path.join(root, 'sub'), { recursive: true });
    await fs.writeFile(path.join(root, 'sub', '.gitignore'), 'secret.txt\n', 'utf-8');
    await fs.writeFile(path.join(root, 'a.log'), 'x', 'utf-8');
    await fs.writeFile(path.join(root, 'keep.log'), 'x', 'utf-8');
    await fs.mkdir(path.join(root, 'build'), { recursive: true });
    await fs.writeFile(path.join(root, 'build', 'out.js'), 'x', 'utf-8');
    await fs.writeFile(path.join(root, 'sub', 'secret.txt'), 'x', 'utf-8');
    await fs.writeFile(path.join(root, 'sub', 'ok.ts'), 'export {};\n', 'utf-8');
    await fs.writeFile(path.join(root, 'plain.txt'), 'x', 'utf-8');
  });

  afterEach(async () => {
    if (root) {
      await fs.rm(root, { recursive: true, force: true });
      root = '';
    }
  });

  it('枚举排除根级/嵌套/目录忽略项，保留否定恢复项', async () => {
    const files = await listWorkspaceRelativeFiles(root, Number.POSITIVE_INFINITY);
    expect(files).toContain('keep.log');
    expect(files).toContain('plain.txt');
    expect(files).toContain('sub/ok.ts');
    expect(files).not.toContain('a.log');
    expect(files).not.toContain('build/out.js');
    expect(files).not.toContain('sub/secret.txt');
  });

  it('结构化目录计数不计入被忽略文件', async () => {
    const folders = buildStructuredWorkspaceFolders(root);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看这个目录',
      [{ kind: 'file_ref', relPath: '.', isDir: true }],
      folders,
    );
    // info 目录内文件：keep.log/plain.txt/sub/ok.ts 计入（.gitignore 与 sub/.gitignore 为配置文件计入 5）
    // info a.log/build/out.js/sub/secret.txt 被排除
    expect(out).toContain('### 工作区目录:');
    expect(out).toContain('包含 5 个文件');
  });
});
```
> 计数口径说明：根 `.gitignore`、`sub/.gitignore` 是普通文件会被计入；若实际计数与 5 不符，以 walkWorkspace 实际口径核对后在断言中修正为正确常量并注明构成。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- --testPathPattern "workspaceGitignoreEnum"`
Expected: FAIL（当前 `respectGitignore: false`，`a.log` 等出现在结果）

- [ ] **Step 3: 实现**

`listWorkspaceRelativeFiles`：`respectGitignore: false` → `respectGitignore: true`；walker 调用处 options 展开改：
```ts
      const entries = await walkWorkspace(
        scanRoot,
        {
          includeDotDirs: scanOptions.includeDotDirs,
          ignoreDirs: scanOptions.ignoreDirs,
          maxFiles: scanOptions.maxFiles,
          followLinks: 'never',
          detail: 'minimal',
          order: 'path',
          gitignore: createGitignoreCascade(scanRoot, fsGitignoreIo),
        },
        localWalkIo,
      );
```
`countFilesUnderDir`：options 对象追加一行：
```ts
      gitignore: createGitignoreCascade(absDir, fsGitignoreIo),
```
import 追加：
```ts
import { createGitignoreCascade, fsGitignoreIo } from '../../../gitignoreCascadeCore';
```

- [ ] **Step 4: 跑测试确认通过 + 枚举回归**

Run: `pnpm test -- --testPathPattern "workspaceGitignoreEnum|workspaceToolsCore|workspaceTodoPeerSkills|workspaceContextCore"`
Expected: PASS（既有枚举测试不受影响——测试树无 `.gitignore`）

---

### Task 7: openclawGrep 接 gitignore（TDD）

**Files:**
- Modify: `src/main/utils/ai/tools/openclaw/grep/tool.ts`（`collectFiles` :196-229、execute 内创建级联）
- Test: `src/main/utils/ai/tools/openclaw/grep/__tests__/gitignore.test.ts`

**Interfaces:**
- Consumes: `createGitignoreCascade`/`fsGitignoreIo`
- Produces: 被忽略文件不进入 content/files_with_matches/count 任一模式

- [ ] **Step 1: 写失败测试**

```ts
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { openclawGrepTool } from '../tool';

/** 临时目录 */
let tmpRoot = '';

describe('openclawGrep .gitignore 过滤', () => {
  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'grep-gitignore-'));
    await fs.writeFile(path.join(tmpRoot, '.gitignore'), '*.log\n!keep.log\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'hit.txt'), 'needle here\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'skip.log'), 'needle in log\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'keep.log'), 'needle kept\n', 'utf-8');
  });

  afterEach(async () => {
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true });
      tmpRoot = '';
    }
  });

  it('被忽略文件不命中；否定恢复文件命中', async () => {
    const result = await openclawGrepTool.execute({
      pattern: 'needle',
      path: tmpRoot,
      outputMode: 'content',
      headLimit: 100,
      maxFileSize: 10 * 1024 * 1024,
    });
    const shaped = result as { results?: Array<{ relativePath?: string; file?: string }> };
    const rels = (shaped.results ?? []).map((r) => r.relativePath ?? r.file ?? '');
    expect(rels.some((r) => r.endsWith('hit.txt'))).toBe(true);
    expect(rels.some((r) => r.endsWith('keep.log'))).toBe(true);
    expect(rels.some((r) => r.endsWith('skip.log'))).toBe(false);
  }, 10000);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- --testPathPattern "grep[/\\]__tests__[/\\]gitignore"`
Expected: FAIL（`skip.log` 命中）

- [ ] **Step 3: 实现**

文件头 import：
```ts
import { createGitignoreCascade, fsGitignoreIo } from '../../../../gitignoreCascadeCore';
```
execute 内（`collectFiles` 定义前）创建实例：
```ts
      // info 每次搜索新建级联（.gitignore 变更即时生效；搜索本身 IO 摊薄读取成本）
      const gitignore = createGitignoreCascade(workingPath, fsGitignoreIo);
```
`collectFiles` 改造（闭包捕获 `gitignore`，追加相对路径参数）：
```ts
      const collectFiles = async (dir: string, relDir: string): Promise<void> => {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          const rel = relDir ? `${relDir}/${entry.name}` : entry.name;

          // 跳过排除的模式
          if (exclude && exclude.some((ex) => entry.name.includes(ex))) {
            continue;
          }

          if (entry.isDirectory()) {
            // 跳过常见的忽略目录
            if (
              ['node_modules', '.git', 'dist', 'build', '.next'].includes(
                entry.name,
              )
            ) {
              continue;
            }
            // info .gitignore 级联：目录被忽略整棵短路
            if (await gitignore.isIgnored(rel, true)) {
              continue;
            }
            await collectFiles(fullPath, rel);
          } else if (entry.isFile()) {
            // info .gitignore 级联：文件被忽略不进入候选
            if (await gitignore.isIgnored(rel, false)) {
              continue;
            }
            // 检查文件是否匹配 glob 模式
            if (globPatterns.length > 0) {
              if (!matchesGlob(fullPath, globPatterns)) {
                continue;
              }
            }
            files.push(fullPath);
          }
        }
      };

      await collectFiles(workingPath, '');
```

- [ ] **Step 4: 跑测试确认通过（含既有 context 测试）**

Run: `pnpm test -- --testPathPattern "openclaw[/\\]grep"`
Expected: PASS

---

### Task 8: openclawGlob 接 gitignore（TDD）

**Files:**
- Modify: `src/main/utils/ai/tools/openclaw/glob/tool.ts`（globby 选项 :87-95）
- Test: `src/main/utils/ai/tools/openclaw/glob/__tests__/limit.test.ts`（追加断言）

**Interfaces:**
- Consumes: globby `gitignore: true`（内置 `ignore` 包级联，与 Task 2 同源）

- [ ] **Step 1: 写失败断言**（追加到既有用例 `limit 截断返回且 total/truncated 按全量匹配数计算` 末尾）

```ts
    expect(globbyMock).toHaveBeenCalledWith(
      expect.objectContaining({ gitignore: true }),
    );
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- --testPathPattern "glob[/\\]__tests__[/\\]limit"`
Expected: FAIL（未传 `gitignore`）

- [ ] **Step 3: 实现**

globby 调用选项对象内追加一行：
```ts
        gitignore: true,
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- --testPathPattern "glob[/\\]__tests__[/\\]limit"`
Expected: PASS

---

### Task 9: searchInFiles 接 gitignore + 入参对象化（TDD）

**Files:**
- Modify: `src/main/utils/ai/tools/basics/searchInFiles.ts`（`searchInDirectory` :88-129、execute :152）
- Test: `src/main/utils/ai/tools/basics/__tests__/searchInFiles.test.ts`（追加用例）

**Interfaces:**
- Consumes: `createGitignoreCascade`/`fsGitignoreIo`、`GitignoreCascade`
- Produces: `searchInDirectory(dir, relDir, ctx)`（对象入参，满足 >3 参数规约）

- [ ] **Step 1: 写失败测试**（追加）

```ts
  it('.gitignore 忽略项不命中、否定恢复项命中', async () => {
    await fs.writeFile(path.join(tmpRoot, '.gitignore'), '*.ignored\n!important.ignored\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'a.ignored'), 'needle here\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'important.ignored'), 'needle kept\n', 'utf-8');
    await fs.writeFile(path.join(tmpRoot, 'b.txt'), 'needle plain\n', 'utf-8');

    const output = await searchInFiles.execute({
      directory: tmpRoot,
      query: 'needle',
    });

    const details = (output as { details?: { total?: number; results?: string[] } }).details;
    const joined = (details?.results ?? []).join('\n');
    expect(joined).toContain('important.ignored');
    expect(joined).toContain('b.txt');
    expect(joined).not.toContain('a.ignored');
  }, 10000);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- --testPathPattern "basics[/\\]__tests__[/\\]searchInFiles"`
Expected: FAIL（`a.ignored` 命中）

- [ ] **Step 3: 实现**

文件头 import：
```ts
import {
  createGitignoreCascade,
  fsGitignoreIo,
  type GitignoreCascade,
} from '../../../gitignoreCascadeCore';
```
`searchInDirectory` 整体重构为对象入参：
```ts
/** 递归搜索上下文（对象入参，避免位置参数膨胀） */
interface SearchWalkContext {
  /** .gitignore 级联判定器 */
  gitignore: GitignoreCascade;
  /** 搜索文本 */
  query: string;
  /** 文件扩展名限制（缺省全部） */
  extensions?: string[];
  /** 排除目录/文件名 */
  exclude: string[];
  /** 命中结果收集 */
  results: string[];
}

/**
 * 递归搜索目录中的文件内容
 * @param dir 当前目录绝对路径
 * @param relDir 相对搜索根的目录路径（正斜杠；根为 ''）
 * @param ctx 搜索上下文
 */
async function searchInDirectory(
  dir: string,
  relDir: string,
  ctx: SearchWalkContext,
): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = pathMod.join(dir, entry.name);
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;

    if (ctx.exclude.includes(entry.name)) {
      continue;
    }

    if (entry.isDirectory()) {
      // info .gitignore 级联：目录被忽略整棵短路
      if (await ctx.gitignore.isIgnored(rel, true)) {
        continue;
      }
      // info 递归进入子目录（传 fullPath；误传 dir 会在首个子目录上无限递归）
      await searchInDirectory(fullPath, rel, ctx);
    } else if (entry.isFile()) {
      // info .gitignore 级联：文件被忽略不进入候选
      if (await ctx.gitignore.isIgnored(rel, false)) {
        continue;
      }
      if (ctx.extensions && ctx.extensions.length > 0) {
        const ext = pathMod.extname(entry.name);
        if (!ctx.extensions.includes(ext)) continue;
      }

      try {
        const content = await fs.readFile(fullPath, 'utf-8');
        if (content.includes(ctx.query)) {
          const lines = content.split('\n');
          lines.forEach((line, index) => {
            if (line.includes(ctx.query)) {
              ctx.results.push(
                `${fullPath}:${index + 1}: ${line.trim().substring(0, 100)}`,
              );
            }
          });
        }
      } catch {
        // 忽略二进制文件或读取错误
      }
    }
  }
}
```
execute 调用处（:152）改为：
```ts
      const results: string[] = [];
      await searchInDirectory(directory, '', {
        gitignore: createGitignoreCascade(directory, fsGitignoreIo),
        query,
        ...(extensions !== undefined ? { extensions } : {}),
        exclude,
        results,
      });
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- --testPathPattern "basics[/\\]__tests__[/\\]searchInFiles"`
Expected: PASS（既有 3 用例 + 新用例）

---

### Task 10: 全量门禁与验收

**Files:** 无新改动（只跑门禁；发现问题回对应任务修）

- [ ] **Step 1: 相关域全测试**

Run: `pnpm test -- --testPathPattern "gitignoreCascade|fsScanCache|workspaceWalk|workspaceContext|workspaceToolsCore|workspaceTodoPeer|workspaceStructuredRefs|terminalSnapshotInjection|workspaceGitignoreEnum|searchInFiles|openclaw[/\\](grep|glob)" --forceExit`
Expected: 全 PASS（套件存在 jest 退出泄漏时用 `--forceExit` 收口）

- [ ] **Step 2: 类型 + Lint + 注释门禁**

Run:
```powershell
pnpm run typecheck:changed
node node_modules/eslint/bin/eslint.js "src/main/utils/gitignoreCascadeCore.ts" "src/main/utils/__tests__/gitignoreCascadeCore.test.ts" "src/main/utils/aiRuntime/ide/chat/fsScanCacheCore.ts" "src/main/utils/aiRuntime/ide/chat/workspaceWalkCore.ts" "src/main/utils/aiRuntime/ide/chat/workspaceContextCore.ts" "src/main/utils/aiRuntime/ide/chat/ideChatService.ts" "src/main/utils/aiRuntime/ide/__tests__/workspaceGitignoreEnum.test.ts" "src/main/utils/ai/tools/openclaw/grep/tool.ts" "src/main/utils/ai/tools/openclaw/glob/tool.ts" "src/main/utils/ai/tools/basics/searchInFiles.ts"
pnpm run rules:check
```
Expected: 全部退出码 0

- [ ] **Step 3: 智能体验收**

派发只读审查智能体（范围 = 本计划全部改动文件），按正确性（级联裁决/键分区/BFS 语义/await 完整性）、AGENTS 合规（无 any/注释规范/注释溯源）、回归风险三项给结论（P0/P1/P2 + 验收通过与否）。

---

## Self-Review 记录

1. **Spec 覆盖**：S1→Task 2；S2→Task 4；S3→Task 5/6；S4→Task 5；S5→Task 6/7/8/9；S6→各任务测试步 + Task 10；S7 依赖→Task 1。spec 3.2 已按计划同步为「级联自带 IO、WalkIo 不变」。
2. **占位符**：全计划无 TBD/占位（所有代码步骤均给出可落盘实现；Task 9 结果行格式与既有实现逐字一致）。
3. **类型一致性**：`GitignoreCascade.isIgnored(relPath, isDir)` 在 Task 2/4/6/7/9 一致；`runCachedScanAsync` 签名 Task 3 定义、Task 5 消费一致；`respectGitignore` Task 3 定义、Task 5( false )/Task 6( true ) 消费一致。
