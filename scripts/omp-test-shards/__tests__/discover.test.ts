/** 测试发现纯函数测试。 */
import {
  countTestCases,
  deriveDirectoryKey,
  isTestFile,
} from '../discover';

describe('isTestFile', () => {
  it('识别测试命名文件', () => {
    expect(isTestFile('src/main/utils/clock.test.ts')).toBe(true);
    expect(isTestFile('src/renderer/src/hooks/useFoo.test.tsx')).toBe(true);
    expect(isTestFile('scripts/omp-phase7/__tests__/report.test.ts')).toBe(true);
  });

  it('识别 __tests__ 目录下的普通文件', () => {
    expect(isTestFile('src/main/utils/__tests__/fixture.ts')).toBe(true);
  });

  it('排除 helpers、mock、构建产物与 setup 文件', () => {
    expect(isTestFile('src/main/utils/__tests__/helpers/dom.ts')).toBe(false);
    expect(isTestFile('src/main/utils/__mocks__/electron.ts')).toBe(false);
    expect(isTestFile('dist/app.test.ts')).toBe(false);
    expect(isTestFile('node_modules/pkg/foo.test.ts')).toBe(false);
    expect(isTestFile('src/renderer/setupTests.ts')).toBe(false);
    expect(isTestFile('src/main/utils/clock.ts')).toBe(false);
  });
});

describe('deriveDirectoryKey', () => {
  it('按前三段目录分组并去掉 __tests__', () => {
    expect(deriveDirectoryKey('src/main/utils/aiRuntime/ide/x.test.ts')).toBe(
      'src/main/utils',
    );
    expect(deriveDirectoryKey('src/main/utils/__tests__/x.test.ts')).toBe(
      'src/main/utils',
    );
    expect(deriveDirectoryKey('scripts/omp-phase7/__tests__/x.test.ts')).toBe(
      'scripts/omp-phase7',
    );
  });

  it('目录不足时按现有层级分组', () => {
    expect(deriveDirectoryKey('src/main/x.test.ts')).toBe('src/main');
    expect(deriveDirectoryKey('root.test.ts')).toBe('.');
  });
});

describe('countTestCases', () => {
  it('统计 it/test 声明，忽略 describe', () => {
    const source = [
      "describe('小组', () => {",
      "  it('一', () => {});",
      "  test('二', () => {});",
      "  it.each([1])('三 %s', () => {});",
      "  it.skip('跳过', () => {});",
      "  test.todo('待办');",
      '});',
    ].join('\n');
    expect(countTestCases(source)).toBe(5);
  });
});
