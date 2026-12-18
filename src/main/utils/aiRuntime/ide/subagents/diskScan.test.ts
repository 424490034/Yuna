/**
 * diskScan.test — 磁盘子代理扫描测试（tmpdir）
 * 覆盖：frontmatter 解析、缺 name 回退文件名、损坏跳过、多根去重
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { loadDiskSubagents } from './diskScan';

/** 创建临时工作区 */
async function makeTmpWorkspace(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-subagent-scan-'));
}

/** 写入一个子代理 md 定义（`<ws>/<dirName>/<agentsDirName>/*.md`；OpenCode 官方为单数 agent） */
async function writeAgentMd(
  ws: string,
  dirName: string,
  fileName: string,
  content: string,
  agentsDirName = 'agents',
): Promise<void> {
  const dir = path.join(ws, dirName, agentsDirName);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, fileName), content, 'utf8');
}

describe('loadDiskSubagents', () => {
  it('解析 frontmatter 完整定义（name/description/memoryScope/正文 instructions）', async () => {
    const ws = await makeTmpWorkspace();
    await writeAgentMd(
      ws,
      '.yuna',
      'reviewer.md',
      '---\nname: reviewer\ndescription: 代码审查\nmemoryScope: project\n---\n按规范审查代码变更。',
    );

    const defs = await loadDiskSubagents(ws);

    expect(defs).toHaveLength(1);
    expect(defs[0]).toMatchObject({
      name: 'reviewer',
      description: '代码审查',
      memoryScope: 'project',
      instructions: '按规范审查代码变更。',
      origin: 'disk',
      enabled: true,
    });
  });

  it('缺 name 时回退文件名；enabled: false 解析', async () => {
    const ws = await makeTmpWorkspace();
    await writeAgentMd(ws, '.yuna', 'helper.md', '---\ndescription: 助手\nenabled: false\n---\n正文指令');

    const defs = await loadDiskSubagents(ws);

    expect(defs[0]?.name).toBe('helper');
    expect(defs[0]?.enabled).toBe(false);
  });

  it('frontmatter 值内含 --- 时不误截正文', async () => {
    const ws = await makeTmpWorkspace();
    await writeAgentMd(
      ws,
      '.yuna',
      'tagged.md',
      '---\nname: tagged\ndescription: perf---hotfix 专家\n---\n正文指令保持完整',
    );

    const defs = await loadDiskSubagents(ws);

    expect(defs[0]?.description).toBe('perf---hotfix 专家');
    expect(defs[0]?.instructions).toBe('正文指令保持完整');
  });

  it('非法内容（空文件）跳过不抛错', async () => {
    const ws = await makeTmpWorkspace();
    await writeAgentMd(ws, '.yuna', 'empty.md', '');

    const defs = await loadDiskSubagents(ws);
    // 空文件回退文件名仍可归一为合法定义（instructions 为空）
    expect(defs).toHaveLength(1);
    expect(defs[0]?.instructions).toBe('');
  });

  it('多根扫描去重：.yuna 优先于 .claude/.cursor/.opencode', async () => {
    const ws = await makeTmpWorkspace();
    await writeAgentMd(ws, '.claude', 'shared.md', '---\nname: shared\ndescription: claude 版\n---\nc');
    await writeAgentMd(ws, '.yuna', 'shared.md', '---\nname: shared\ndescription: yuna 版\n---\ny');
    await writeAgentMd(ws, '.cursor', 'cursor-only.md', '---\nname: cursor-only\n---\nx');
    await writeAgentMd(ws, '.opencode', 'oc-only.md', '---\nname: oc-only\n---\no');

    const defs = await loadDiskSubagents(ws);

    const names = defs.map((d) => d.name).sort();
    expect(names).toEqual(['cursor-only', 'oc-only', 'shared']);
    const shared = defs.find((d) => d.name === 'shared');
    expect(shared?.description).toBe('yuna 版');
  });

  it('opencode 兼容：官方单数 agent 目录与复数 agents 目录均识别', async () => {
    const ws = await makeTmpWorkspace();
    // info OpenCode 官方文档约定 .opencode/agent/（单数）
    await writeAgentMd(ws, '.opencode', 'novelist.md', '---\nname: novelist\ndescription: 写作代理\n---\n写正文', 'agent');
    // info 部分生态沿用复数 agents/
    await writeAgentMd(ws, '.opencode', 'reviewer.md', '---\nname: reviewer\ndescription: 审查代理\n---\n审代码', 'agents');

    const defs = await loadDiskSubagents(ws);

    const names = defs.map((d) => d.name).sort();
    expect(names).toEqual(['novelist', 'reviewer']);
    expect(defs.find((d) => d.name === 'novelist')?.description).toBe('写作代理');
  });

  it('frontmatter inheritMainCapabilities 透传为布尔 true', async () => {
    const ws = await makeTmpWorkspace();
    await writeAgentMd(
      ws,
      '.yuna',
      'cua.md',
      '---\nname: cua\ndescription: 桌面代理\ninheritMainCapabilities: true\nspawns: false\n---\n操作真实界面。',
    );

    const defs = await loadDiskSubagents(ws);

    expect(defs).toHaveLength(1);
    expect(defs[0]?.inheritMainCapabilities).toBe(true);
    expect(defs[0]?.spawns).toBe(false);
  });

  it('未声明 inheritMainCapabilities 的旧磁盘定义不写入该字段', async () => {
    const ws = await makeTmpWorkspace();
    await writeAgentMd(ws, '.yuna', 'plain.md', '---\nname: plain\n---\n正文');

    const defs = await loadDiskSubagents(ws);

    expect(defs[0]).not.toHaveProperty('inheritMainCapabilities');
  });

  it('无 agents 目录时返回空数组', async () => {
    const ws = await makeTmpWorkspace();
    expect(await loadDiskSubagents(ws)).toEqual([]);
  });
});
