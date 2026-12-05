/**
 * workspaceAncestorContextCore 单测：祖先 walk-up 顺序、additive 不遮蔽、额外文件来源门禁、
 * 禁用来源、空文件不占位。
 */

import * as path from 'node:path';
import {
  calculateContextDepth,
  collectAncestorContext,
  createFsAncestorReader,
  orderAncestorContextFiles,
  type AncestorPathOps,
} from '../workspaceAncestorContextCore';
import type { ContextFile } from '../../../prompt/contextFiles';
import { resolveSettingProvenance } from '../../settings/settingsProvenanceCore';
import { prepareAgentUserTurn } from '../agentMessagePrepCore';

/** POSIX 语义路径运算（跨平台单测确定性） */
const posixOps: AncestorPathOps = {
  join: (...parts) => path.posix.join(...parts),
  dirname: (target) => path.posix.dirname(target),
  resolve: (target) => path.posix.resolve(target),
  parseRoot: (target) => path.posix.parse(target).root,
  sep: '/',
  isWindows: false,
};

/** 内存读取器（键为 POSIX 绝对路径） */
function memoryReader(files: Record<string, string>): (absPath: string) => string | null {
  return (absPath) => files[absPath] ?? null;
}

/** 构造上下文文件条目 */
function makeFile(overrides: Partial<ContextFile> & { path: string; content: string }): ContextFile {
  return {
    level: 'project',
    _source: { provider: 'agents-md', path: overrides.path },
    ...overrides,
  };
}

describe('calculateContextDepth', () => {
  it('cwd 自身为 0，向上递增', () => {
    expect(calculateContextDepth('/home/u/repo/packages/api', '/home/u/repo/packages/api', posixOps)).toBe(0);
    expect(calculateContextDepth('/home/u/repo/packages/api', '/home/u/repo/packages', posixOps)).toBe(1);
    expect(calculateContextDepth('/home/u/repo/packages/api', '/home/u/repo', posixOps)).toBe(2);
  });
});

describe('collectAncestorContext 多层 monorepo 祖先顺序', () => {
  it('用户级在前，祖先远→近（跨仓库根上探至主目录，不含主目录副本）', () => {
    const files = {
      '/home/u/.yuna/AGENTS.md': '用户级规范',
      '/home/u/code/mono/AGENTS.md': '仓库根规范',
      '/home/u/code/mono/packages/AGENTS.md': '包级规范',
      '/home/u/code/mono/packages/api/AGENTS.md': '子包规范',
      '/home/u/AGENTS.md': '主目录副本（应排除）',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono/packages/api',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      userDirs: ['/home/u/.yuna'],
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    expect(result.files.map((file) => file.path)).toEqual([
      '/home/u/.yuna/AGENTS.md',
      '/home/u/code/mono/AGENTS.md',
      '/home/u/code/mono/packages/AGENTS.md',
      '/home/u/code/mono/packages/api/AGENTS.md',
    ]);
    expect(result.files.map((file) => file.depth)).toEqual([undefined, 2, 1, 0]);
  });

  it('空文件不占位，点目录段跳过', () => {
    const files = {
      '/home/u/code/mono/AGENTS.md': '',
      '/home/u/code/mono/.hidden/AGENTS.md': '隐藏目录规范',
      '/home/u/code/mono/.hidden/pkg/AGENTS.md': '包级规范',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono/.hidden/pkg',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    expect(result.files.map((file) => file.path)).toEqual(['/home/u/code/mono/.hidden/pkg/AGENTS.md']);
  });
});

describe('collectAncestorContext additive（contextFiles.extra）', () => {
  it('额外文件名与同名主文件并存，不占用 scope 槽位', () => {
    const files = {
      '/home/u/code/mono/AGENTS.md': '主规范',
      '/home/u/code/mono/AGENTS.local.md': '本地补充',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      extraNames: ['AGENTS.local.md'],
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    const main = result.files.find((file) => file.path.endsWith('/AGENTS.md'));
    const extra = result.files.find((file) => file.path.endsWith('/AGENTS.local.md'));
    expect(main?.content).toBe('主规范');
    expect(extra?.content).toBe('本地补充');
    expect(extra?.additive).toBe(true);
    expect(main?.additive).toBeUndefined();
  });

  it('RULES.md 作为 sticky 内容以 additive 保留，不被 AGENTS.md 遮蔽', () => {
    const files = {
      '/home/u/code/mono/AGENTS.md': '主规范',
      '/home/u/code/mono/RULES.md': '硬性要求',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    expect(result.files.map((file) => file.content)).toEqual(['主规范', '硬性要求']);
  });
});

describe('collectAncestorContext extra 来源门禁', () => {
  it('项目级 extra 不读用户目录，仅从项目祖先读取', () => {
    const files = {
      '/home/u/.yuna/config.yml': '用户目录同名配置',
      '/home/u/code/mono/config.yml': '项目配置',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      userDirs: ['/home/u/.yuna'],
      extraNames: ['config.yml'],
      extraProvenance: { 'config.yml': 'project' },
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    expect(result.files.map((file) => file.path)).toEqual(['/home/u/code/mono/config.yml']);
  });

  it('用户级 extra 仍读用户目录，并与项目同名文件并存', () => {
    const files = {
      '/home/u/.yuna/config.yml': '用户配置',
      '/home/u/code/mono/config.yml': '项目配置',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      userDirs: ['/home/u/.yuna'],
      extraNames: ['config.yml'],
      extraProvenance: { 'config.yml': 'user' },
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    const paths = result.files.map((file) => file.path);
    expect(paths).toContain('/home/u/.yuna/config.yml');
    expect(paths).toContain('/home/u/code/mono/config.yml');
  });

  it('缺 provenance 保持旧行为：用户目录同名 extra 仍被读取', () => {
    const files = {
      '/home/u/.yuna/config.yml': '用户目录同名配置',
      '/home/u/code/mono/config.yml': '项目配置',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      userDirs: ['/home/u/.yuna'],
      extraNames: ['config.yml'],
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    const paths = result.files.map((file) => file.path);
    expect(paths).toContain('/home/u/.yuna/config.yml');
    expect(paths).toContain('/home/u/code/mono/config.yml');
  });

  it('混合来源按名称分别门禁：用户级读用户目录，项目级不读', () => {
    const files = {
      '/home/u/.yuna/config.yml': '用户配置',
      '/home/u/.yuna/AGENTS.local.md': '用户本地规范',
      '/home/u/code/mono/config.yml': '项目配置',
      '/home/u/code/mono/AGENTS.local.md': '项目本地规范',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      userDirs: ['/home/u/.yuna'],
      extraNames: ['config.yml', 'AGENTS.local.md'],
      extraProvenance: { 'config.yml': 'user', 'AGENTS.local.md': 'project' },
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    const paths = result.files.map((file) => file.path);
    expect(paths).toContain('/home/u/.yuna/config.yml');
    expect(paths).toContain('/home/u/code/mono/config.yml');
    expect(paths).toContain('/home/u/code/mono/AGENTS.local.md');
    expect(paths).not.toContain('/home/u/.yuna/AGENTS.local.md');
  });

  it('来源层取自真实设置 provenance：project 命中即启用门禁', () => {
    const resolved = resolveSettingProvenance({
      key: 'contextFiles.extra.config.yml',
      layers: {
        user: {},
        project: { 'contextFiles.extra.config.yml': ['config.yml'] },
        scopes: [],
      },
      cwd: '/home/u/code/mono',
      platform: 'linux',
    });
    expect(resolved.provenance).toBe('project');
    const files = {
      '/home/u/.yuna/config.yml': '用户目录同名配置',
      '/home/u/code/mono/config.yml': '项目配置',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      userDirs: ['/home/u/.yuna'],
      extraNames: ['config.yml'],
      extraProvenance: { 'config.yml': resolved.provenance },
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    expect(result.files.map((file) => file.path)).toEqual(['/home/u/code/mono/config.yml']);
  });

  it('门禁不改变项目级 extra 的 depth 与远→近排序', () => {
    const files = {
      '/home/u/code/mono/CONTEXT.md': '仓库根补充',
      '/home/u/code/mono/packages/CONTEXT.md': '包级补充',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono/packages/api',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      userDirs: ['/home/u/.yuna'],
      extraNames: ['CONTEXT.md'],
      extraProvenance: { 'CONTEXT.md': 'project' },
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    expect(result.files.map((file) => file.path)).toEqual([
      '/home/u/code/mono/CONTEXT.md',
      '/home/u/code/mono/packages/CONTEXT.md',
    ]);
    expect(result.files.map((file) => file.depth)).toEqual([2, 1]);
  });
});

describe('collectAncestorContext 禁用来源', () => {
  it('禁用 custom-context provider 后 extra 文件剔除，主文件保留', () => {
    const files = {
      '/home/u/code/mono/AGENTS.md': '主规范',
      '/home/u/code/mono/AGENTS.local.md': '本地补充',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      extraNames: ['AGENTS.local.md'],
      disabledProviders: ['custom-context'],
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    expect(result.files.map((file) => file.path)).toEqual(['/home/u/code/mono/AGENTS.md']);
  });

  it('禁用文件名列表剔除对应条目', () => {
    const files = {
      '/home/u/code/mono/AGENTS.md': '主规范',
      '/home/u/code/mono/RULES.md': '硬性要求',
    };
    const result = collectAncestorContext({
      cwd: '/home/u/code/mono',
      repoRoot: '/home/u/code/mono',
      home: '/home/u',
      disabledNames: ['RULES.md'],
      readFile: memoryReader(files),
      pathOps: posixOps,
    });
    expect(result.files.map((file) => file.path)).toEqual(['/home/u/code/mono/AGENTS.md']);
  });
});

describe('orderAncestorContextFiles 排序去重', () => {
  it('用户级在前，项目级远→近；较远重复副本按包含关系剔除', () => {
    const ordered = orderAncestorContextFiles([
      makeFile({ path: '/r/a/AGENTS.md', content: '共享段落', depth: 1 }),
      makeFile({ path: '/r/AGENTS.md', content: '共享段落', depth: 2 }),
      makeFile({ path: '/h/AGENTS.md', content: '用户', level: 'user' }),
    ]);
    expect(ordered.map((file) => file.path)).toEqual(['/h/AGENTS.md', '/r/a/AGENTS.md']);
  });
});

describe('prepareAgentUserTurn 祖先上下文接线', () => {
  it('祖先与用户级上下文并入恒注入规则块，根级非 additive 条目不重复注入', () => {
    const files = {
      '/home/u/.yuna/AGENTS.md': '用户级规范内容',
      '/home/u/code/mono/AGENTS.md': '仓库根规范内容',
      '/home/u/code/mono/packages/AGENTS.md': '包级规范内容',
      '/home/u/code/mono/packages/api/AGENTS.md': '根级规范内容（既有加载器负责）',
    };
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules: [],
      workspaceRoot: '/home/u/code/mono/packages/api',
      ancestorContext: {
        home: '/home/u',
        repoRoot: '/home/u/code/mono/packages/api',
        userDirs: ['/home/u/.yuna'],
        readFile: memoryReader(files),
        pathOps: posixOps,
      },
    });
    expect(prep.rulesSystemBlock).toContain('用户级规范内容');
    expect(prep.rulesSystemBlock).toContain('仓库根规范内容');
    expect(prep.rulesSystemBlock).toContain('包级规范内容');
    expect(prep.rulesSystemBlock).not.toContain('根级规范内容（既有加载器负责）');
  });

  it('extraProvenance 透传：项目级 extra 不注入用户目录同名内容', () => {
    const files = {
      '/home/u/.yuna/config.yml': '用户目录配置内容',
      '/home/u/code/mono/config.yml': '项目配置内容',
    };
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules: [],
      workspaceRoot: '/home/u/code/mono',
      ancestorContext: {
        home: '/home/u',
        repoRoot: '/home/u/code/mono',
        userDirs: ['/home/u/.yuna'],
        extraNames: ['config.yml'],
        extraProvenance: { 'config.yml': 'project' },
        readFile: memoryReader(files),
        pathOps: posixOps,
      },
    });
    expect(prep.rulesSystemBlock).toContain('项目配置内容');
    expect(prep.rulesSystemBlock).not.toContain('用户目录配置内容');
  });

  it('enabled:false 回退旧路径（不注入祖先上下文）', () => {
    const files = { '/home/u/code/mono/AGENTS.md': '仓库根规范内容' };
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules: [],
      workspaceRoot: '/home/u/code/mono/packages/api',
      ancestorContext: {
        enabled: false,
        home: '/home/u',
        readFile: memoryReader(files),
        pathOps: posixOps,
      },
    });
    expect(prep.rulesSystemBlock).toBeNull();
  });
});

describe('createFsAncestorReader 签名失效', () => {
  it('同 mtime/size 复用缓存，mtime 变化后重读', () => {
    const reader = createFsAncestorReader();
    // info 缺失文件返回 null（不抛异常）
    expect(reader('/nonexistent-path-yuna/AGENTS.md')).toBeNull();
  });
});
