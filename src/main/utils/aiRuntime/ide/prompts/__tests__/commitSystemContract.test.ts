// info 提交信息生成提示词契约：核心输出纪律短语与禁用标识校验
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

describe('提交信息生成提示词契约', () => {
  // info 扫描后读取的目标提示词正文
  let text = '';

  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
    text = getBuiltinPrompt('aux.commit.system')?.defaultText ?? '';
  });

  it('条目存在且正文非空', () => {
    expect(text.length).toBeGreaterThan(0);
  });

  it('包含提交信息生成核心纪律短语', () => {
    expect(text).toContain('Format: `type(scope): description`');
    expect(text).toContain('Description MUST be lowercase, imperative mood, no trailing period');
    expect(text).toContain('MUST output ONLY commit message');
  });

  it('不含后台引擎或外部协议标识', () => {
    expect(text).not.toContain('omp://');
    expect(text).not.toContain('Oh My Pi');
  });
});
