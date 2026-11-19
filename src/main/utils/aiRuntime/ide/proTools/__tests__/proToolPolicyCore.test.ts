/**
 * 专业工具调用策略测试：显式启用、工具白名单、路径根、只读与网络拒绝。
 */

import path from 'node:path';
import os from 'node:os';
import {
  decideProToolInvocation,
  type ProToolPolicy,
} from '../proToolPolicyCore';
import {
  PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES,
  PRO_TOOL_DEFAULT_TIMEOUT_MS,
} from '../proToolRunnerCore';

/** 策略根目录 */
const root = path.join(os.tmpdir(), 'pro-tool-policy-root');

describe('proToolPolicyCore 启用与工具白名单', () => {
  it('默认关闭时拒绝调用并给出可见原因', () => {
    const decision = decideProToolInvocation({}, { tool: 'ida' });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('disabled');
    expect(decision.reason).toContain('默认关闭');
  });

  it('工具不在白名单时拒绝调用', () => {
    const policy: ProToolPolicy = { enabled: true, allowedTools: ['markit'] };
    const decision = decideProToolInvocation(policy, { tool: 'ida' });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('tool_not_allowed');
    expect(decision.reason).toContain('ida');
  });

  it('显式启用且未配置白名单时允许调用', () => {
    const decision = decideProToolInvocation({ enabled: true }, { tool: 'stencil' });
    expect(decision.allowed).toBe(true);
    expect(decision.code).toBe('allowed');
    expect(decision.effectiveTimeoutMs).toBe(PRO_TOOL_DEFAULT_TIMEOUT_MS);
    expect(decision.effectiveMaxOutputBytes).toBe(PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES);
  });
});

describe('proToolPolicyCore 运行与输出上限', () => {
  it('请求超时和输出上限被策略钳制', () => {
    const policy: ProToolPolicy = { enabled: true, maxRuntimeMs: 500, maxOutputBytes: 1024 };
    const decision = decideProToolInvocation(policy, {
      tool: 'sharpshooter',
      timeoutMs: 9000,
      maxOutputBytes: 9000,
    });
    expect(decision.allowed).toBe(true);
    expect(decision.effectiveTimeoutMs).toBe(500);
    expect(decision.effectiveMaxOutputBytes).toBe(1024);
  });
});

describe('proToolPolicyCore 网络与写入权限', () => {
  it('默认拒绝网络访问，允许后才放行', () => {
    const denied = decideProToolInvocation({ enabled: true }, { tool: 'ida', network: true });
    expect(denied.allowed).toBe(false);
    expect(denied.code).toBe('network_denied');

    const allowed = decideProToolInvocation(
      { enabled: true, allowNetwork: true },
      { tool: 'ida', network: true },
    );
    expect(allowed.allowed).toBe(true);
  });

  it('只读策略拒绝任何写入路径', () => {
    const decision = decideProToolInvocation(
      { enabled: true, readOnly: true, allowedRoots: [root] },
      { tool: 'stencil', writePaths: [path.join(root, 'out.bin')] },
    );
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('write_denied');
  });

  it('未配置允许根目录时默认拒绝写入', () => {
    const decision = decideProToolInvocation(
      { enabled: true },
      { tool: 'stencil', writePaths: [path.join(root, 'out.bin')] },
    );
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('path_not_allowed');
  });

  it('允许根目录内的写入并拒绝越界路径', () => {
    const inside = decideProToolInvocation(
      { enabled: true, allowedRoots: [root] },
      { tool: 'markit', writePaths: [path.join(root, 'nested', 'out.md')] },
    );
    expect(inside.allowed).toBe(true);

    const outside = decideProToolInvocation(
      { enabled: true, allowedRoots: [root] },
      { tool: 'markit', writePaths: [path.join(root, '..', 'escape.md')] },
    );
    expect(outside.allowed).toBe(false);
    expect(outside.code).toBe('path_not_allowed');
    expect(outside.reason).toContain('允许');
  });

  it('配置根目录时拒绝越界工作目录', () => {
    const decision = decideProToolInvocation(
      { enabled: true, allowedRoots: [root] },
      { tool: 'sharpshooter', cwd: path.resolve(root, '..') },
    );
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('path_not_allowed');
  });
});
