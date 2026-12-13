import { createPythonKernel } from '../pythonRunnerCore';
import type { PythonKernel } from '../pythonRunnerCore';
import type { EvalCellResult } from '../evalTypes';

// 断言单元格成功并返回文本
function requireText(result: EvalCellResult): string {
  expect(result.status).toBe('ok');
  return result.output?.text ?? '';
}

describe('python kernel env passthrough', () => {
  jest.setTimeout(20000);

  // 当前测试内核
  let kernel: PythonKernel | null = null;

  // 清理临时环境与内核
  afterEach(() => {
    kernel?.dispose();
    kernel = null;
    delete process.env.PY_PASS_EXACT;
    delete process.env.PY_PASS_PREFIX_ONE;
    delete process.env.PY_PASS_PROVIDER_API_KEY;
    delete process.env.OPENAI_API_KEY;
  });

  it('按白名单继承环境变量并阻断 provider 密钥', async () => {
    process.env.PY_PASS_EXACT = 'exact-value';
    process.env.PY_PASS_PREFIX_ONE = 'prefix-value';
    process.env.PY_PASS_PROVIDER_API_KEY = 'should-block';
    process.env.OPENAI_API_KEY = 'should-block';

    kernel = await createPythonKernel({
      perCellTimeoutMs: 3000,
      envPassthrough: {
        names: ['PY_PASS_EXACT', 'PY_PASS_PROVIDER_API_KEY'],
        prefixes: ['PY_PASS_PREFIX_'],
      },
    });

    const result = await kernel.runCell({
      code: [
        'import os',
        'print(os.environ.get("PY_PASS_EXACT", ""))',
        'print(os.environ.get("PY_PASS_PREFIX_ONE", ""))',
        'print(os.environ.get("PY_PASS_PROVIDER_API_KEY", "missing"))',
        'print(os.environ.get("OPENAI_API_KEY", "missing"))',
      ].join('\n'),
    });

    expect(requireText(result)).toContain('exact-value');
    expect(requireText(result)).toContain('prefix-value');
    expect(requireText(result)).toContain('missing');
  });

  it('显式注入仍可用且敏感键被阻断', async () => {
    kernel = await createPythonKernel({
      perCellTimeoutMs: 3000,
      env: { PY_EVAL_MARKER: 'yes', ZHIPU_API_KEY: 'secret' },
    });

    const result = await kernel.runCell({
      code: [
        'import os',
        'print(os.environ.get("PY_EVAL_MARKER", ""))',
        'print(os.environ.get("ZHIPU_API_KEY", "missing"))',
      ].join('\n'),
    });

    expect(requireText(result)).toContain('yes');
    expect(requireText(result)).toContain('missing');
  });
});
