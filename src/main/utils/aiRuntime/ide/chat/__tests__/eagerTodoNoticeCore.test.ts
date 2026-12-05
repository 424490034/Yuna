/**
 * eagerTodoNoticeCore 单测 + 目录资源与接线契约。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readFileSync } from 'node:fs';

import {
  getBuiltinPrompt,
  scanBuiltinPromptCatalogFromDir,
} from '../../prompts/builtinPromptCatalog';
import { shouldOfferEagerTodo } from '../eagerTodoNoticeCore';

/** 仓库内真实资源根 */
function repoPromptsRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, 'resources', 'builtin-prompts');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    dir = path.dirname(dir);
  }
  throw new Error('builtin-prompts 资源根未定位到');
}

describe('shouldOfferEagerTodo', () => {
  const base = { hasAssistantTurns: false, todoCount: 0, delegationBias: 'eager', continuation: false };

  it('首轮无 todo 且 eager/balanced 时提醒', () => {
    expect(shouldOfferEagerTodo(base)).toBe(true);
    expect(shouldOfferEagerTodo({ ...base, delegationBias: 'balanced' })).toBe(true);
  });

  it('已有 assistant 轮 / 已有 todo / 续跑 / gated 均不提醒', () => {
    expect(shouldOfferEagerTodo({ ...base, hasAssistantTurns: true })).toBe(false);
    expect(shouldOfferEagerTodo({ ...base, todoCount: 2 })).toBe(false);
    expect(shouldOfferEagerTodo({ ...base, continuation: true })).toBe(false);
    expect(shouldOfferEagerTodo({ ...base, delegationBias: 'gated' })).toBe(false);
    expect(shouldOfferEagerTodo({ ...base, delegationBias: 'restrained' })).toBe(false);
  });
});

describe('目录资源 runtime.eagerTodo', () => {
  it('存在且为软提醒、含跳过琐碎请求指引', () => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
    const def = getBuiltinPrompt('runtime.eagerTodo');
    expect(def).not.toBeNull();
    const text = def?.defaultText ?? '';
    expect(text).toContain('Consider calling `TodoWrite`');
    expect(text).toContain('Skip this for trivial requests');
    expect(text).not.toContain('omp://');
  });
});

describe('eagerTodo 接线契约', () => {
  it('ideChatService 在轮次上下文注入首轮软提醒', () => {
    const svc = readFileSync(path.join(__dirname, '..', 'ideChatService.ts'), 'utf8');
    expect(svc).toContain('shouldOfferEagerTodo(');
    expect(svc).toContain("'runtime.eagerTodo'");
  });
});
