/**
 * @jest-environment node
 *
 * V3 接线契约：Gemini Provider 的 fetch 链在最外层挂载续段包装，
 * 首段与续段请求共用引用改写与请求体整形；行为由 googleContinuationFetch 单测覆盖。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** modelFactory 源码（接线契约断言数据源） */
const modelFactorySource = readFileSync(join(__dirname, '..', 'modelFactory.ts'), 'utf8');

/** 截取 Google Gemini 分支源码 */
function googleBranch(): string {
  const start = modelFactorySource.indexOf("case 'google-gemini'");
  const end = modelFactorySource.indexOf("case 'openai-responses'", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return modelFactorySource.slice(start, end);
}

describe('V3 Gemini 长解码续段接线', () => {
  it('导入续段 fetch 包装', () => {
    expect(modelFactorySource).toContain(
      "import { createGoogleContinuationFetch } from './googleContinuationFetch';",
    );
  });

  it('Gemini 分支在最外层包装续段', () => {
    const branch = googleBranch();
    expect(branch).toContain('createGoogleContinuationFetch({');
    expect(branch).toContain('baseFetch: createProviderFileReferenceFetch(');
    // info 续段包装结果交给 Google Provider 使用
    expect(branch).toContain('fetch: googleReferenceFetch');
  });
});
