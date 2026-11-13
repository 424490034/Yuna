/**
 * agentApprovalCore 测试 — 调用级工作目录（args.cwd）参与受限目录审批升级
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  resolveRestrictedFolderGateAction,
  shouldGateShellCommand,
  shouldGateWriteTool,
} from '../agentApprovalCore';
import type { RestrictedFolderSafetySettings } from '../agentApprovalCore';

describe('受限目录审批升级（调用级 args.cwd）', () => {
  /** 临时工作区根 */
  let workRoot = '';
  /** 受限目录（位于工作区内） */
  let secretDir = '';

  beforeAll(() => {
    workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'restricted-cwd-gate-'));
    secretDir = path.join(workRoot, 'secrets');
    fs.mkdirSync(secretDir);
    fs.writeFileSync(path.join(secretDir, 'key.txt'), 'k');
    fs.writeFileSync(path.join(workRoot, 'outside.txt'), 'o');
  });

  afterAll(() => {
    fs.rmSync(workRoot, { recursive: true, force: true });
  });

  /** 构造启用受限目录的安全设置（会话工作区为 workRoot） */
  const settings = (): RestrictedFolderSafetySettings => ({
    confirmWrites: false,
    mistakeLimitEnabled: true,
    mistakeThreshold: 5,
    shellPermissionMode: 'always',
    skipSafeShellCommandsConfirm: true,
    shouldAvoidPermissionPrompts: false,
    toolPermissionRules: [],
    restrictedFolders: [secretDir],
    restrictedFolderCwd: workRoot,
  });

  it('shell：命令自带 cwd 在受限目录内时强制审批（即使会话工作区在外）', () => {
    expect(shouldGateShellCommand(settings(), 'git status', secretDir)).toBe(true);
    expect(shouldGateShellCommand(settings(), 'git status', workRoot)).toBe(false);
  });

  it('shell：相对 cwd 按会话工作区解析后命中', () => {
    expect(shouldGateShellCommand(settings(), 'git status', 'secrets')).toBe(true);
  });

  it('write：写目标在外但调用 cwd 在受限目录内仍强制审批（宁严不宽）', () => {
    expect(
      shouldGateWriteTool(settings(), path.join(workRoot, 'outside.txt'), secretDir),
    ).toBe(true);
  });

  it('gate action：相对目标按 args.cwd 解析后判定', () => {
    const hit = resolveRestrictedFolderGateAction({
      restrictedFolders: [secretDir],
      toolName: 'read_file',
      args: { cwd: 'secrets', path: 'key.txt' },
      cwd: workRoot,
      interactive: false,
    });
    expect(hit?.action).toBe('reject');
    expect(hit?.reason).toContain('secrets');
  });
});
