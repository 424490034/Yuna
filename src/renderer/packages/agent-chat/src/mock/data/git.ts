/** mock 数据 — Git */

/** mock Git 数据（git:* 返回值） */
export const mockGit = {
  /** git:status */
  status: {
    available: true,
    branch: 'main',
    ahead: 0,
    behind: 0,
    staged: [],
    unstaged: [],
    untracked: [],
  },
  /** git:listBranches */
  branches: {
    current: 'main',
    list: ['main', 'dev', 'feature/async-migration'],
  },
};
