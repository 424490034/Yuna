// info 磁盘命令发现内核测试：frontmatter 解析、多目录扫描优先级与合并去重
import {
  DISK_COMMAND_DIRS,
  mergeDiscoveredCommands,
  parseCommandFrontmatter,
  scanCommandDirectories,
  scanCommandDirectory,
  stripCommandFrontmatter,
  type CommandScanDeps,
} from '../commandDiscoveryCore';

/** 构造内存文件系统替身 */
function createDeps(files: Record<string, string>): CommandScanDeps {
  return {
    readdir: async (dirAbs) => {
      const prefix = `${dirAbs}/`;
      const names = new Set<string>();
      for (const key of Object.keys(files)) {
        if (key.startsWith(prefix)) {
          const rest = key.slice(prefix.length);
          if (!rest.includes('/')) {
            names.add(rest);
          }
        }
      }
      return [...names].map((name) => ({ name, isFile: true }));
    },
    readFile: async (fileAbs) => {
      const content = files[fileAbs];
      if (content === undefined) {
        throw new Error(`missing: ${fileAbs}`);
      }
      return content;
    },
  };
}

describe('parseCommandFrontmatter', () => {
  it('解析 name/description/invocation 并去引号', () => {
    const raw = ['---', 'name: "部署"', 'description: 上线流程', 'invocation: prompt', '---', '正文'].join(
      '\n',
    );
    expect(parseCommandFrontmatter(raw)).toEqual({
      name: '部署',
      description: '上线流程',
      invocation: 'prompt',
    });
  });

  it('解析 side: true 侧路命令标记', () => {
    const raw = ['---', 'description: 侧问', 'side: true', '---', '正文'].join('\n');
    expect(parseCommandFrontmatter(raw)).toEqual({ description: '侧问', side: true });
  });

  it('解析位置参数声明', () => {
    const raw = ['---', 'positionalArgs: true', '---', '正文'].join('\n');
    expect(parseCommandFrontmatter(raw)).toEqual({ positionalArgs: true });
    const shortForm = ['---', 'args: positional', '---', '正文'].join('\n');
    expect(parseCommandFrontmatter(shortForm)).toEqual({ positionalArgs: true });
  });

  it('无 frontmatter 返回空对象', () => {
    expect(parseCommandFrontmatter('正文')).toEqual({});
  });
});

describe('stripCommandFrontmatter', () => {
  it('剥离 frontmatter 段', () => {
    const raw = ['---', 'name: x', '---', ' 正文 ', ''].join('\n');
    expect(stripCommandFrontmatter(raw)).toBe(' 正文 \n');
  });
});

describe('scanCommandDirectory', () => {
  it('文件名去 .md 即 slash 名，正文即模板，目录写入 commandDir', async () => {
    const deps = createDeps({
      '/ws/.yuna/commands/deploy.md': ['---', 'description: 部署', '---', '部署到 $ARGUMENTS'].join('\n'),
      '/ws/.yuna/commands/legacy.txt': 'not markdown',
    });
    const out = await scanCommandDirectory({ dirAbs: '/ws/.yuna/commands', deps });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      name: 'deploy',
      slash: 'deploy',
      description: '部署',
      body: '部署到 $ARGUMENTS',
      commandDir: '/ws/.yuna/commands',
    });
  });

  it('side: true 随扫描结果透传', async () => {
    const deps = createDeps({
      '/ws/.yuna/commands/ask.md': ['---', 'side: true', '---', '回答 $ARGUMENTS'].join('\n'),
    });
    const out = await scanCommandDirectory({ dirAbs: '/ws/.yuna/commands', deps });
    expect(out[0]).toMatchObject({ slash: 'ask', side: true });
  });

  it('目录缺失返回空数组', async () => {
    const out = await scanCommandDirectory({ dirAbs: '/nope', deps: createDeps({}) });
    expect(out).toEqual([]);
  });
});

describe('scanCommandDirectories', () => {
  it('按目录顺序先到先得', async () => {
    const deps = createDeps({
      '/ws/.yuna/commands/review.md': '内置评审',
      '/ws/.claude/commands/review.md': '第三方评审',
      '/ws/.claude/commands/extra.md': '额外命令',
    });
    const out = await scanCommandDirectories({
      dirsAbs: ['/ws/.yuna/commands', '/ws/.claude/commands'],
      deps,
    });
    expect(out.map((entry) => entry.slash)).toEqual(['review', 'extra']);
    expect(out[0]?.body).toBe('内置评审');
  });
});

describe('mergeDiscoveredCommands', () => {
  it('设置域已占用触发词跳过，项目级优先用户级', () => {
    const project = [
      { name: 'a', slash: 'plan', body: 'p', commandDir: '/ws/.yuna/commands' },
      { name: 'b', slash: 'deploy', body: 'p2', commandDir: '/ws/.yuna/commands' },
    ];
    const user = [
      { name: 'c', slash: 'deploy', body: 'u', commandDir: '/home/.yuna/commands' },
      { name: 'd', slash: 'summary', body: 'u2', commandDir: '/home/.yuna/commands' },
    ];
    const merged = mergeDiscoveredCommands({
      project,
      user,
      takenSlash: new Set(['PLAN']),
    });
    expect(merged.map((entry) => entry.slash)).toEqual(['deploy', 'summary']);
    expect(merged[0]?.body).toBe('p2');
  });
});

describe('DISK_COMMAND_DIRS', () => {
  it('覆盖三个命令目录', () => {
    expect(DISK_COMMAND_DIRS).toEqual([
      '.yuna/commands',
      '.claude/commands',
      '.opencode/commands',
    ]);
  });
});
