import {
  collectAtWorkspacePathsInText,
  listWorkspaceRelativeFiles,
} from '../chat/workspaceContextCore';
import {
  getTodos,
  normalizeTodoItems,
  setTodos,
  clearTodos,
  formatTodoDiff,
  getActiveTodo,
} from '../chat/todoCore';
import {
  parseSkillExtractionResponse,
  sanitizeSkillSlug,
  shouldRunSkillExtraction,
  renderSkillFile,
} from '../chat/extractSkillsCore';
import {
  buildEscalateAnswerPrompt,
  buildPeerAnswerPrompt,
  formatPeerAnswer,
  normalizePeerRequestArgs,
} from '../team/teamPeerCore';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('workspaceContextCore @ 引用展开', () => {
  it('按出现顺序收集命中路径并去重', () => {
    const refs = collectAtWorkspacePathsInText(
      '请看 @src/a.ts 和 @src/b/c.ts，再对比 @src/a.ts',
      ['src/a.ts', 'src/b/c.ts', 'src/b/c.tsx'],
    );
    expect(refs).toEqual(['src/a.ts', 'src/b/c.ts']);
  });

  it('最长路径优先匹配避免前缀吞并', () => {
    const refs = collectAtWorkspacePathsInText('看 @src/a.tsx', ['src/a.ts', 'src/a.tsx']);
    expect(refs).toEqual(['src/a.tsx']);
  });

  it('未命中时原样返回', () => {
    const refs = collectAtWorkspacePathsInText('邮箱 user@test.com', ['src/a.ts']);
    expect(refs).toEqual([]);
  });

  it('真实目录列举跳过 node_modules 与隐藏目录', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wsctx-'));
    try {
      fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'node_modules', 'x'), { recursive: true });
      fs.mkdirSync(path.join(tmp, '.git'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'src', 'a.ts'), 'x');
      fs.writeFileSync(path.join(tmp, 'node_modules', 'x', 'i.js'), 'x');
      fs.writeFileSync(path.join(tmp, '.git', 'config'), 'x');
      const files = await listWorkspaceRelativeFiles(tmp);
      expect(files).toContain('src/a.ts');
      expect(files.some((f) => f.includes('node_modules'))).toBe(false);
      expect(files.some((f) => f.includes('.git'))).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('todoCore 任务清单', () => {
  it('归一化过滤非法项并截断', () => {
    const items = normalizeTodoItems([
      { content: 'A', status: 'in_progress' },
      { content: '', status: 'pending' },
      'bad',
      null,
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].activeForm).toBe('A');
  });

  it('setTodos 空列表删除记录', () => {
    setTodos('t-todo', [{ content: 'x' }]);
    expect(getTodos('t-todo')).toHaveLength(1);
    setTodos('t-todo', []);
    expect(getTodos('t-todo')).toHaveLength(0);
    clearTodos('t-todo');
  });

  it('getActiveTodo 返回进行中项', () => {
    setTodos('t-todo2', [
      { content: 'p', status: 'pending' },
      { content: 'run', status: 'in_progress', activeForm: 'Running' },
    ]);
    expect(getActiveTodo('t-todo2')?.content).toBe('run');
    clearTodos('t-todo2');
  });

  it('formatTodoDiff 输出增删统计', () => {
    const diff = formatTodoDiff(
      [{ content: 'old', status: 'pending', activeForm: 'old' }],
      [{ content: 'new', status: 'in_progress', activeForm: 'new' }],
    );
    expect(diff).toContain('+ [in_progress] new');
    expect(diff).toContain('- [pending] old');
  });
});

describe('extractSkillsCore 技能自提取', () => {
  it('slug 归一化 kebab-case', () => {
    expect(sanitizeSkillSlug('Deploy Staging!')).toBe('deploy-staging');
    expect(sanitizeSkillSlug('')).toBe('');
    expect(sanitizeSkillSlug('a'.repeat(41))).toBe('');
  });

  it('严格 JSON 与片段提取均可解析', () => {
    const strict = parseSkillExtractionResponse(
      '{"should_create":true,"skill":{"slug":"s1","name":"N","description":"D","steps":["a"]}}',
    );
    expect(strict.should_create).toBe(true);
    const wrapped = parseSkillExtractionResponse(
      '前置说明 {"should_create":true,"skill":{"slug":"s2","name":"N","description":"D"}} 后置',
    );
    expect(wrapped.skill?.slug).toBe('s2');
  });

  it('should_create false 或缺 slug 拒绝', () => {
    expect(parseSkillExtractionResponse('{"should_create":false}').should_create).toBe(false);
    expect(
      parseSkillExtractionResponse('{"should_create":true,"skill":{"name":"N"}}').skill,
    ).toBeUndefined();
  });

  it('阈值判定', () => {
    expect(shouldRunSkillExtraction({ toolCallsSinceBaseline: 3 })).toBe(false);
    expect(shouldRunSkillExtraction({ toolCallsSinceBaseline: 5 })).toBe(true);
    expect(shouldRunSkillExtraction({ toolCallsSinceBaseline: 9, enabled: false })).toBe(false);
  });

  it('SKILL.md 渲染含 frontmatter 与章节', () => {
    const md = renderSkillFile(
      {
        slug: 'demo',
        name: 'Demo',
        description: 'd',
        triggers: ['t1'],
        steps: ['s1'],
        tools: ['Read'],
        pitfalls: [],
        verification: ['v1'],
      },
      5,
    );
    expect(md).toContain('auto_created: true');
    expect(md).toContain('## 执行步骤');
    expect(md).toContain('tool_calls: 5');
  });
});

describe('teamPeerCore 专家间通信', () => {
  it('归一化校验必填字段', () => {
    expect(normalizePeerRequestArgs({}).ok).toBe(false);
    expect(normalizePeerRequestArgs({ askExpertId: 'a' }).ok).toBe(false);
    expect(normalizePeerRequestArgs({ askExpertId: 'a', question: 'q' }).ok).toBe(true);
  });

  it('prompt 构造含边界指令', () => {
    expect(buildPeerAnswerPrompt({ fromExpertName: 'A', question: 'q', context: '' })).toContain(
      '不要执行文件修改',
    );
    expect(
      buildEscalateAnswerPrompt({ fromExpertName: 'A', blocker: 'b', question: 'q', context: '' }),
    ).toContain('裁决');
  });

  it('空回答降级提示', () => {
    expect(formatPeerAnswer(null, 'B')).toContain('暂时无法回应');
    expect(formatPeerAnswer('  ', 'B')).toContain('暂时无法回应');
    expect(formatPeerAnswer('ok', 'B')).toContain('【来自 B 的回答】');
  });
});
