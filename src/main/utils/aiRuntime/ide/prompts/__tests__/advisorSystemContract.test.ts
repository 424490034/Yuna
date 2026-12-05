// info 旁路审阅提示词契约：建议纪律、分级输出与禁用引擎标识校验
import * as fs from 'node:fs';
import * as path from 'node:path';
import { scanBuiltinPromptCatalogFromDir, getBuiltinPrompt } from '../builtinPromptCatalog';

/** 定位仓库资源根（resources/builtin-prompts） */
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

describe('旁路审阅 advisor 提示词契约', () => {
  // info 扫描后读取的目标提示词正文
  let text = '';

  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
    text = getBuiltinPrompt('agent.advisor.system')?.defaultText ?? '';
  });

  it('条目存在、分类为 agent 且版本已递增', () => {
    const entry = getBuiltinPrompt('agent.advisor.system');
    expect(entry).not.toBeNull();
    expect(entry?.category).toBe('agent');
    expect(entry?.version).toBeGreaterThanOrEqual(2);
    expect(text.length).toBeGreaterThan(0);
  });

  it('包含英文建议纪律关键句', () => {
    expect(text).toContain('sidecar advisor');
    expect(text).toContain('read-only');
    expect(text).toContain('advice');
    expect(text).toContain('concrete technical risk');
  });

  it('保留分级输出契约', () => {
    expect(text).toContain('`nit`');
    expect(text).toContain('`concern`');
    expect(text).toContain('`blocker`');
    expect(text).toContain('non-blocker notes');
  });

  it('不含引擎专属或外部协议标识', () => {
    expect(text).not.toContain('hub');
    expect(text).not.toContain('xd://propose');
    expect(text).not.toContain('typed yield');
    expect(text).not.toContain('typedYield');
    expect(text).not.toContain('workpool');
    expect(text).not.toContain('omp://');
    expect(text).not.toContain('Oh My Pi');
  });
});
