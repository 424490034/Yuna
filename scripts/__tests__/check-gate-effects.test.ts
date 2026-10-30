// check-gate 真实 effects 集成测试：对临时 git 仓库验证非 ASCII 路径指纹（防 quotepath 回归）
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { computeFingerprint } from '../lib/check-gate-core';
import { createEffects } from '../lib/check-gate-effects';

/** 在临时仓库内执行 git 命令（stderr 丢弃，避免 init 提示噪音） */
function git(root: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).toString('utf8');
}

describe('check-gate-effects 真实 git 集成', () => {
  // 临时仓库根目录
  let root: string;

  // 初始化独立仓库并配置提交身份（每个用例共享基线）
  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'gate-effects-'));
    git(root, ['init']);
    git(root, ['config', 'user.email', 'gate@test.local']);
    git(root, ['config', 'user.name', 'gate']);
    git(root, ['commit', '--allow-empty', '-m', 'init']);
  });

  // 清理临时仓库
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('变更集中的非 ASCII 路径保持原样且可哈希（quotepath 回归防护）', () => {
    const effects = createEffects(root);
    const target = path.join(root, '功能文档.md');
    writeFileSync(target, '# 第一版\n', 'utf8');
    git(root, ['add', '功能文档.md']);
    git(root, ['commit', '-m', 'add-cn-file']);
    const head = effects.getHead();
    writeFileSync(target, '# 第二版内容\n', 'utf8');

    const paths = effects.listDiffPaths(head);
    // 核心断言：路径原样输出，不含 C 转义引号
    expect(paths).toContain('功能文档.md');
    expect(paths.some((item) => item.includes('"') || item.includes('\\3'))).toBe(false);

    // 核心断言：内容可哈希，不落入 DELETED 占位
    const files = computeFingerprint(effects, head);
    const expected = createHash('sha256').update('# 第二版内容\n', 'utf8').digest('hex');
    expect(files['功能文档.md']).toBe(expected);
    expect(files['功能文档.md']).not.toBe('DELETED');
  });

  it('未跟踪的非 ASCII 文件进入指纹', () => {
    const effects = createEffects(root);
    // 临时文件统一由 afterAll 递归清理：单独 rmSync 该路径会触发环境级原生崩溃（node 24.13 + Windows）
    writeFileSync(path.join(root, '未跟踪文件.txt'), 'content', 'utf8');

    const paths = effects.listUntrackedPaths();
    expect(paths).toContain('未跟踪文件.txt');

    const files = computeFingerprint(effects, effects.getHead());
    expect(files['未跟踪文件.txt']).not.toBeUndefined();
    expect(files['未跟踪文件.txt']).not.toBe('DELETED');
  });
});
