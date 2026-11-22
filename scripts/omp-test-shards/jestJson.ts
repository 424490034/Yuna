/** 解析 Jest --json 输出，转为分片结果与未归类失败。 */
import path from 'node:path';
import type {
  JestAssertionResult,
  JestJsonResult,
  JestTestResult,
  ParsedJestShard,
} from './types';

/** 失败信息最大保留长度。 */
const MAX_MESSAGE_LENGTH = 600;

/** 判断是否为普通对象。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取字符串字段。 */
function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

/** 统一转换正斜杠。 */
function toPosix(value: string): string {
  return value.split('\\').join('/');
}

/** 清洗失败信息中的本机绝对路径并截断。 */
export function sanitizeMessage(message: string, rootDir: string): string {
  const variants = [rootDir, toPosix(rootDir), rootDir.split('\\').join('/')];
  let output = message;
  for (const variant of variants) {
    if (variant) {
      output = output.split(variant).join('<root>');
    }
  }
  output = output.replace(/[A-Za-z]:\\[^\s'"]+/g, '<path>');
  output = output.replace(/\s+/g, ' ').trim();
  return output.slice(0, MAX_MESSAGE_LENGTH);
}

/** 解析单个断言结果。 */
function readAssertions(value: unknown): JestAssertionResult[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isRecord).map((entry) => {
    const messages = entry.failureMessages;
    return {
      status: readString(entry, 'status'),
      title: readString(entry, 'title'),
      fullName: readString(entry, 'fullName'),
      failureMessages: Array.isArray(messages)
        ? messages.filter((item): item is string => typeof item === 'string')
        : [],
    };
  });
}

/** 解析单个文件结果。 */
function readTestResult(value: unknown): JestTestResult | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  return {
    name: readString(value, 'name'),
    status: readString(value, 'status'),
    message: readString(value, 'message'),
    startTime: typeof value.startTime === 'number' ? value.startTime : undefined,
    endTime: typeof value.endTime === 'number' ? value.endTime : undefined,
    assertionResults: readAssertions(value.assertionResults),
  };
}

/** 解析 Jest JSON 字符串。 */
export function parseJestJson(raw: string, rootDir: string): ParsedJestShard {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) {
    throw new Error('Jest JSON 结构无效');
  }
  const result = parsed as unknown as JestJsonResult;
  const files: ParsedJestShard['files'] = [];
  const failures: ParsedJestShard['failures'] = [];
  let computedTotal = 0;
  let computedPassed = 0;
  let computedFailed = 0;
  let computedPending = 0;

  for (const rawResult of result.testResults ?? []) {
    const testResult = readTestResult(rawResult);
    if (!testResult) {
      continue;
    }
    const absoluteOrRelative = testResult.name;
    const relativePath = toPosix(
      path.isAbsolute(absoluteOrRelative)
        ? path.relative(rootDir, absoluteOrRelative)
        : absoluteOrRelative,
    );
    const assertions = testResult.assertionResults;
    let fileFailed = 0;
    for (const assertion of assertions) {
      if (assertion.status === 'failed') {
        fileFailed += 1;
        const message = sanitizeMessage(
          assertion.failureMessages.join('\n') || testResult.message,
          rootDir,
        );
        failures.push({
          file: relativePath,
          testName: assertion.fullName || assertion.title || '<unknown>',
          message,
        });
      } else if (assertion.status === 'passed') {
        computedPassed += 1;
      } else {
        computedPending += 1;
      }
      computedTotal += 1;
    }
    computedFailed += fileFailed;
    if (fileFailed === 0 && testResult.status === 'failed') {
      failures.push({
        file: relativePath,
        testName: '<suite>',
        message: sanitizeMessage(testResult.message, rootDir),
      });
    }
    const start = testResult.startTime ?? 0;
    const end = testResult.endTime ?? 0;
    files.push({
      path: relativePath,
      testCount: assertions.length,
      durationMs: end > start ? end - start : 0,
      status:
        testResult.status === 'passed'
          ? 'passed'
          : testResult.status === 'failed'
            ? 'failed'
            : 'skipped',
    });
  }

  return {
    files,
    failures,
    numTotalTests: result.numTotalTests ?? computedTotal,
    numPassedTests: result.numPassedTests ?? computedPassed,
    numFailedTests: result.numFailedTests ?? computedFailed,
    numPendingTests: result.numPendingTests ?? computedPending,
  };
}
