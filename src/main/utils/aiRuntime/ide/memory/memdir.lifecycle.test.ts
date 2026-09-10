/**
 * memdir.lifecycle.test — 记忆生命周期测试（tmpdir）
 * 覆盖：索引截断边界、forget 删除与穿越拒绝、USER.md 重建、子目录写入
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  truncateEntrypointContent,
  forgetMemoryFiles,
  rebuildUserProfile,
  appendMemoryNotes,
  scanMemoryTopicFiles,
  buildMemoryEntrypoint,
  MEMORY_ENTRYPOINT_NAME,
} from './memdir';

/** 创建临时工作区 */
async function makeTmpWorkspace(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-memdir-'));
}

describe('truncateEntrypointContent', () => {
  it('199 行不截断；201 行截断附警告', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `l${i}`).join('\n');
    expect(truncateEntrypointContent(lines(199))).not.toContain('已截断');
    const cut = truncateEntrypointContent(lines(201));
    expect(cut).toContain('已截断');
    expect(cut.split('\n').length).toBeLessThanOrEqual(202);
  });

  it('超 25KB 截断', () => {
    const big = 'x'.repeat(26 * 1024);
    expect(truncateEntrypointContent(big)).toContain('已截断');
  });

  it('超限截断且切点为 UTF-8 多字节字符时不产生乱码', () => {
    const big = '汉'.repeat(8600); // 约 25.8KB，切点大概率落在 3 字节序列中间
    const cut = truncateEntrypointContent(big);
    expect(cut).not.toContain('\uFFFD');
  });
});

describe('forgetMemoryFiles', () => {
  it('删除命中文件并重建索引；未命中忽略；拒绝穿越', async () => {
    const ws = await makeTmpWorkspace();
    const written = await appendMemoryNotes(ws, [
      { title: '旧记忆', description: '过时', type: 'project', content: '内容' },
      { title: '新记忆', description: '有效', type: 'user', content: '内容' },
    ]);
    const memoryDir = path.join(ws, '.yuna', 'memory');
    expect(written).toHaveLength(2);

    // info 穿越路径拒绝
    const evilDeleted = await forgetMemoryFiles(memoryDir, ['../../evil.md']);
    expect(evilDeleted).toBe(0);

    const deleted = await forgetMemoryFiles(memoryDir, [written[0] as string]);
    expect(deleted).toBe(1);
    const remaining = await scanMemoryTopicFiles(memoryDir);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.filename).toBe(written[1]);
  });
});

describe('rebuildUserProfile', () => {
  it('聚合 type=user 记忆；空态写说明', async () => {
    const ws = await makeTmpWorkspace();
    const memoryDir = path.join(ws, '.yuna', 'memory');
    await fs.mkdir(memoryDir, { recursive: true });
    await fs.writeFile(
      path.join(memoryDir, 'a.md'),
      '---\nname: 偏好A\ndescription: 喜欢简洁\ntype: user\n---\n内容',
      'utf8',
    );
    await fs.writeFile(
      path.join(memoryDir, 'b.md'),
      '---\nname: 事实B\ndescription: 项目事实\ntype: project\n---\n内容',
      'utf8',
    );
    // info 重建索引（USER.md 聚合依赖 type 字段）
    const headers = await scanMemoryTopicFiles(memoryDir);
    await fs.writeFile(
      path.join(memoryDir, MEMORY_ENTRYPOINT_NAME),
      buildMemoryEntrypoint(headers),
      'utf8',
    );

    await rebuildUserProfile(ws);
    const userMd = await fs.readFile(path.join(memoryDir, 'USER.md'), 'utf8');
    expect(userMd).toContain('偏好A');
    expect(userMd).not.toContain('事实B');

    // info 空态：删除 user 记忆后重建
    await fs.rm(path.join(memoryDir, 'a.md'));
    await rebuildUserProfile(ws);
    const emptyMd = await fs.readFile(path.join(memoryDir, 'USER.md'), 'utf8');
    expect(emptyMd).toContain('暂无');
  });
});

describe('appendMemoryNotes 子目录', () => {
  it('category 子目录写入且可被扫描；穿越 category 被清洗', async () => {
    const ws = await makeTmpWorkspace();
    const written = await appendMemoryNotes(ws, [
      {
        title: '分类记忆',
        description: '测试',
        type: 'project',
        content: '内容',
        category: '../../evil',
      },
    ]);
    expect(written).toHaveLength(1);
    // info 穿越被清洗为合法目录名（不逃逸出 memory 目录）
    const headers = await scanMemoryTopicFiles(path.join(ws, '.yuna', 'memory'));
    expect(headers.length).toBeGreaterThanOrEqual(1);
  });
});
