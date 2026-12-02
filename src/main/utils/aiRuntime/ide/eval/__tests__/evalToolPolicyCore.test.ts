import { join } from 'node:path';

import { createEvalToolPolicy } from '../evalToolPolicyCore';

// 当前仓库根目录，用作路径作用域基准
const ROOT = process.cwd();

// 路径作用域子目录
const SANDBOX = join(ROOT, 'sandbox');

describe('evalToolPolicyCore', () => {
  it('默认禁用所有工具并返回结构化原因', () => {
    const policy = createEvalToolPolicy();

    const decision = policy.evaluate({ tool: 'read', path: 'note.txt' });

    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('disabled');
    expect(decision.reason).toContain('禁用');
  });

  it('显式启用后按允许列表放行或拒绝', () => {
    const policy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['read'],
      rootDir: ROOT,
    });

    const allowed = policy.evaluate({ tool: 'read', path: 'note.txt' });
    expect(allowed.allowed).toBe(true);
    expect(allowed.code).toBe('allowed');

    const denied = policy.evaluate({ tool: 'edit', path: 'note.txt' });
    expect(denied.allowed).toBe(false);
    expect(denied.code).toBe('tool-not-allowed');
    expect(denied.reason).toContain('允许列表');
  });

  it('未配置允许列表时启用后放行只读操作', () => {
    const policy = createEvalToolPolicy({ enabled: true, rootDir: ROOT });

    const decision = policy.evaluate({ tool: 'read', path: 'note.txt' });

    expect(decision.allowed).toBe(true);
  });

  it('要求审批但未审批时拒绝，审批后放行', () => {
    const policy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['edit'],
      rootDir: ROOT,
      requireApproval: true,
    });

    const pending = policy.evaluate({ tool: 'edit', path: 'note.txt' });
    expect(pending.allowed).toBe(false);
    expect(pending.code).toBe('approval-required');
    expect(pending.requiresApproval).toBe(true);

    const approved = policy.evaluate({ tool: 'edit', path: 'note.txt', approved: true });
    expect(approved.allowed).toBe(true);
  });

  it('只读模式拒绝写操作与命令执行', () => {
    const policy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['read', 'edit', 'bash'],
      rootDir: ROOT,
      readOnly: true,
      allowCommands: true,
    });

    expect(policy.evaluate({ tool: 'edit', path: 'note.txt' }).code).toBe('read-only');
    expect(policy.evaluate({ tool: 'bash', command: 'ls' }).code).toBe('read-only');
    expect(policy.evaluate({ tool: 'read', path: 'note.txt' }).allowed).toBe(true);
  });

  it('拒绝逃逸作用域的路径', () => {
    const policy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['read'],
      rootDir: SANDBOX,
    });

    expect(policy.evaluate({ tool: 'read', path: 'inside.txt' }).allowed).toBe(true);
    expect(policy.evaluate({ tool: 'read', path: '../secret.txt' }).code).toBe(
      'path-outside-scope',
    );
    expect(policy.evaluate({ tool: 'read', path: join(ROOT, 'other.txt') }).code).toBe(
      'path-outside-scope',
    );
  });

  it('允许列表之外的显式路径同样被拒绝', () => {
    const policy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['read'],
      allowedPaths: [SANDBOX],
    });

    expect(policy.evaluate({ tool: 'read', path: join(SANDBOX, 'a.txt') }).allowed).toBe(true);
    expect(policy.evaluate({ tool: 'read', path: join(ROOT, 'b.txt') }).code).toBe(
      'path-outside-scope',
    );
  });

  it('网络操作默认拒绝，显式放行后允许', () => {
    const deniedPolicy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['fetch'],
      rootDir: ROOT,
    });
    expect(deniedPolicy.evaluate({ tool: 'fetch', operation: 'network' }).code).toBe(
      'network-denied',
    );

    const allowedPolicy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['fetch'],
      rootDir: ROOT,
      allowNetwork: true,
    });
    expect(allowedPolicy.evaluate({ tool: 'fetch', operation: 'network' }).allowed).toBe(true);
  });

  it('命令执行默认拒绝，显式放行后允许', () => {
    const deniedPolicy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['bash'],
      rootDir: ROOT,
    });
    expect(deniedPolicy.evaluate({ tool: 'bash', command: 'ls' }).code).toBe('command-denied');

    const allowedPolicy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['bash'],
      rootDir: ROOT,
      allowCommands: true,
    });
    expect(allowedPolicy.evaluate({ tool: 'bash', command: 'ls' }).allowed).toBe(true);
  });

  it('按会话统计调用次数并在超限后拒绝', () => {
    const policy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['read'],
      rootDir: ROOT,
      maxCalls: 2,
    });

    expect(policy.evaluate({ tool: 'read', path: 'a.txt' }).allowed).toBe(true);
    expect(policy.evaluate({ tool: 'read', path: 'b.txt' }).allowed).toBe(true);
    expect(policy.evaluate({ tool: 'read', path: 'c.txt' }).code).toBe('call-limit-exceeded');
    expect(policy.callCount).toBe(2);

    policy.reset();
    expect(policy.callCount).toBe(0);
    expect(policy.evaluate({ tool: 'read', path: 'd.txt' }).allowed).toBe(true);
  });

  it('被拒绝的调用不消耗调用次数', () => {
    const policy = createEvalToolPolicy({
      enabled: true,
      allowedTools: ['edit'],
      rootDir: ROOT,
      requireApproval: true,
      maxCalls: 1,
    });

    expect(policy.evaluate({ tool: 'edit', path: 'a.txt' }).code).toBe('approval-required');
    expect(policy.callCount).toBe(0);
    expect(policy.evaluate({ tool: 'edit', path: 'a.txt', approved: true }).allowed).toBe(true);
    expect(policy.callCount).toBe(1);
  });

  it('以两点开头的子目录名在作用域内，绝对越界路径被拒绝', () => {
    const policy = createEvalToolPolicy({ enabled: true, rootDir: ROOT });

    expect(policy.evaluate({ tool: 'read', path: '..hidden/note.txt' }).allowed).toBe(true);
    expect(policy.evaluate({ tool: 'read', path: join(ROOT, '..', 'outside.txt') }).code).toBe(
      'path-outside-scope',
    );
  });
});
