/**
 * @jest-environment node
 */
// info strictToolValidation.formatExpectedToolParameters 单测：期望参数清单与必需项标注
import { formatExpectedToolParameters } from '../strictToolValidation';

describe('formatExpectedToolParameters（期望参数清单）', () => {
  it('列出全部参数并标注必需/可选', () => {
    expect(formatExpectedToolParameters(['path', 'limit'], ['path'])).toBe(
      'path (required), limit (optional)',
    );
  });

  it('无参数全集时退化为必需项清单', () => {
    expect(formatExpectedToolParameters(undefined, ['path'])).toBe('path (required)');
  });

  it('无可列项返回 undefined', () => {
    expect(formatExpectedToolParameters([], [])).toBeUndefined();
    expect(formatExpectedToolParameters(undefined, undefined)).toBeUndefined();
  });
});
