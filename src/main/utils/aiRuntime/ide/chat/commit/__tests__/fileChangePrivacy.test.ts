/**
 * 文件变更隐私边界测试：按路径位置排除敏感目录，文件名不参与判定，工作区外普通文本可记录。
 */

import path from 'node:path';
import { getFileChangePrivacy, isPrivateFileChangePath, type FileChangePrivacyRoots } from '../fileChangePrivacy';

/** 测试基准目录（绝对路径，避免相对路径歧义） */
const base = path.resolve(process.cwd(), 'privacy-fixture');
/** 应用状态目录 */
const userData = path.join(base, 'userData');
/** 日志目录 */
const logs = path.join(base, 'logs');
/** 用户主目录 */
const home = path.join(base, 'home');
/** 系统临时目录 */
const tmp = path.join(base, 'tmp');
/** 工作区根 */
const worktree = path.join(base, 'worktree');

/** 构造默认隐私根（注入路径，不依赖运行环境） */
function makeRoots(managedRoots: readonly string[] = []): FileChangePrivacyRoots {
  return getFileChangePrivacy({
    userDataDir: userData,
    logsDir: logs,
    homeDir: home,
    tmpDir: tmp,
    managedRoots,
    env: {},
  });
}

describe('isPrivateFileChangePath 路径位置判定', () => {
  const roots = makeRoots();

  it('凭据目录按位置整体排除', () => {
    expect(isPrivateFileChangePath(path.join(home, '.ssh', 'id_rsa'), roots)).toBe(true);
    expect(isPrivateFileChangePath(path.join(home, '.aws', 'credentials'), roots)).toBe(true);
    expect(isPrivateFileChangePath(path.join(home, '.config', 'gh', 'hosts.yml'), roots)).toBe(true);
  });

  it('应用状态/日志/临时目录排除', () => {
    const journal = path.join(userData, 'ide-agent-change-journal', 't1', 'changes.jsonl');
    expect(isPrivateFileChangePath(journal, roots)).toBe(true);
    expect(isPrivateFileChangePath(path.join(logs, 'ai.log'), roots)).toBe(true);
    expect(isPrivateFileChangePath(path.join(tmp, 'scratch.ts'), roots)).toBe(true);
  });

  it('内置私有目录按路径层级排除', () => {
    expect(isPrivateFileChangePath(path.join(worktree, '.git', 'config'), roots)).toBe(true);
    expect(isPrivateFileChangePath(path.join(worktree, 'node_modules', 'pkg', 'index.js'), roots)).toBe(true);
  });

  it('文件名规则不参与：工作区内的 credentials.json 仍可记录', () => {
    expect(isPrivateFileChangePath(path.join(worktree, 'credentials.json'), roots)).toBe(false);
    expect(isPrivateFileChangePath(path.join(worktree, 'config', '.env'), roots)).toBe(false);
  });

  it('起始工作区之外的普通文本编辑仍可记录', () => {
    expect(isPrivateFileChangePath(path.join(base, 'outside', 'src.ts'), roots)).toBe(false);
    expect(isPrivateFileChangePath(path.join(worktree, 'src', 'main.ts'), roots)).toBe(false);
  });
});

describe('托管根例外', () => {
  it('状态根内严格嵌套的托管根放行，兄弟目录仍私有', () => {
    const checkout = path.join(userData, 'worktrees', 'checkout');
    const roots = makeRoots([checkout]);
    expect(isPrivateFileChangePath(path.join(checkout, 'src.ts'), roots)).toBe(false);
    expect(isPrivateFileChangePath(path.join(userData, 'worktrees', 'other', 'src.ts'), roots)).toBe(true);
  });

  it('私有路径优先级高于托管根：临时目录内的托管根仍私有', () => {
    const managed = path.join(tmp, 'managed');
    const roots = makeRoots([managed]);
    expect(isPrivateFileChangePath(path.join(managed, 'note.txt'), roots)).toBe(true);
  });
});
