/**
 * restrictedFolderCore 测试 — args.cwd 覆盖解析基准与工具自报附加路径同判
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { findRestrictedFolderReason } from '../restrictedFolderCore';

describe('findRestrictedFolderReason（args.cwd 与附加路径）', () => {
  /** 临时工作区根 */
  let workRoot = '';
  /** 受限目录（位于工作区内） */
  let secretDir = '';

  beforeAll(() => {
    workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'restricted-cwd-'));
    secretDir = path.join(workRoot, 'secrets');
    fs.mkdirSync(secretDir);
    fs.writeFileSync(path.join(secretDir, 'key.txt'), 'k');
    fs.writeFileSync(path.join(workRoot, 'outside.txt'), 'o');
  });

  afterAll(() => {
    fs.rmSync(workRoot, { recursive: true, force: true });
  });

  it('相对路径按 args.cwd 解析：args.cwd 在受限目录内时相对目标命中', () => {
    const reason = findRestrictedFolderReason({
      folders: [secretDir],
      toolName: 'read_file',
      args: { cwd: 'secrets', path: 'key.txt' },
      cwd: workRoot,
    });
    expect(reason).toContain('secrets');
  });

  it('args.cwd 自身作为主体：显式目标在外仍命中（宁严不宽）', () => {
    const reason = findRestrictedFolderReason({
      folders: [secretDir],
      toolName: 'read_file',
      args: { cwd: secretDir, path: path.join(workRoot, 'outside.txt') },
      cwd: workRoot,
    });
    expect(reason).toContain('secrets');
  });

  it('非路径工具按 args.cwd 判定（覆盖会话工作区）', () => {
    expect(
      findRestrictedFolderReason({
        folders: [secretDir],
        toolName: 'run_command',
        args: { cwd: 'secrets' },
        cwd: workRoot,
      }),
    ).toContain('secrets');
    expect(
      findRestrictedFolderReason({
        folders: [secretDir],
        toolName: 'run_command',
        args: { cwd: workRoot },
        cwd: workRoot,
      }),
    ).toBeUndefined();
  });

  it('工具自报附加路径数组统一判定', () => {
    const reason = findRestrictedFolderReason({
      folders: [secretDir],
      toolName: 'read_file',
      args: { paths: [path.join(workRoot, 'outside.txt'), path.join(secretDir, 'key.txt')] },
      cwd: workRoot,
    });
    expect(reason).toContain('secrets');
  });

  it('工具自报附加路径别名字段统一判定', () => {
    const reason = findRestrictedFolderReason({
      folders: [secretDir],
      toolName: 'edit_file',
      args: { filePath: path.join(secretDir, 'key.txt') },
      cwd: workRoot,
    });
    expect(reason).toContain('secrets');
  });

  it('args.cwd 为 URL 形态时不参与本地目录判定', () => {
    expect(
      findRestrictedFolderReason({
        folders: [secretDir],
        toolName: 'read_file',
        args: { cwd: 'https://example.com/work', path: 'outside.txt' },
        cwd: workRoot,
      }),
    ).toBeUndefined();
  });
});
