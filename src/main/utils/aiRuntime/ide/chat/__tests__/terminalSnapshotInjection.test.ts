/**
 * 终端选区快照注入端到端测试：
 * 「终端选区 → 落盘 .yuna/terminal-snapshots/*.log → file_ref 注入 → 模型可见」全链路。
 * 使用真实临时工作区与真实文件读写，断言模型实际收到的注入文本。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  buildStructuredWorkspaceFolders,
  cloneMessagesWithExpandedLastUser,
  expandStructuredUserRefsWithWorkspaceFiles,
} from '../workspaceContextCore';
import {
  buildTerminalSnapshotContent,
  buildTerminalSnapshotRelPath,
  TERMINAL_SNAPSHOT_REL_DIR,
} from '../../../../../../renderer/packages/ide/src/features/yuna/utils/terminalSnapshot';

describe('终端选区快照注入（端到端）', () => {
  let root = '';

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-term-snap-'));
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('快照落盘后 file_ref 注入命令与选中输出，模型可识别来源', async () => {
    // info 模拟「点击添加到对话」：冻结快照并落盘到工作区内
    const relPath = buildTerminalSnapshotRelPath(1700000000000, 'a1b2c3d4');
    const content = buildTerminalSnapshotContent({
      command: 'npm test',
      cwd: 'd:/repo',
      output: 'PASS src/a.test.ts\nFAIL src/b.test.ts\n  2 failed',
      lineCount: 3,
    });
    const abs = path.join(root, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');

    // info 模拟发送：composer wire 文本 + 结构化 parts（与 segmentsToParts 产出一致）
    const folders = buildStructuredWorkspaceFolders(root, []);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      `@${relPath} 看看这个报错`,
      [{ kind: 'file_ref', relPath }],
      folders,
    );

    // info 模型可见：文件路径标题 + 命令 + 目录 + 选中输出原文
    expect(out).toContain(`### 工作区文件: ${relPath}`);
    expect(out).toContain('# 命令: npm test');
    expect(out).toContain('# 目录: d:/repo');
    expect(out).toContain('PASS src/a.test.ts');
    expect(out).toContain('FAIL src/b.test.ts');
    // info 用户原文仍在注入块之后
    expect(out).toContain('看看这个报错');
  });

  it('cloneMessagesWithExpandedLastUser 对末条 user 完成注入（发送链路同款入口）', async () => {
    const relPath = buildTerminalSnapshotRelPath(1700000001000, 'e5f6a7b8');
    const abs = path.join(root, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(
      abs,
      buildTerminalSnapshotContent({ command: 'git status', cwd: 'd:/repo', output: 'nothing to commit', lineCount: 1 }),
      'utf8',
    );

    const out = await cloneMessagesWithExpandedLastUser(
      [{ role: 'user', content: `@${relPath}`, parts: [{ kind: 'file_ref', relPath }] }],
      root,
    );
    expect(out[0].content).toContain(`### 工作区文件: ${relPath}`);
    expect(out[0].content).toContain('# 命令: git status');
    expect(out[0].content).toContain('nothing to commit');
  });

  it('快照文件被用户删除后安全跳过，不产生空注入块', async () => {
    const relPath = buildTerminalSnapshotRelPath(1700000002000, 'deadbeef');
    const folders = buildStructuredWorkspaceFolders(root, []);
    const text = `@${relPath} 看看`;
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      text,
      [{ kind: 'file_ref', relPath }],
      folders,
    );
    // info 文件不存在：不注入任何块，用户原文原样返回（不崩、不产生悬空标题）
    expect(out).toBe(text);
    expect(out).not.toContain('### 工作区文件');
  });

  it('快照落盘目录位于工作区内且不进 git 快照目录约定（.yuna）', () => {
    expect(TERMINAL_SNAPSHOT_REL_DIR.startsWith('.yuna/')).toBe(true);
    expect(buildTerminalSnapshotRelPath(1, 'x')).toBe(`${TERMINAL_SNAPSHOT_REL_DIR}/term-1-x.log`);
  });
});
