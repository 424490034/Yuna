/**
 * 方言教学文本契约测试。
 *
 * 口径：
 * - 已登记方言的系统提示段需承载各自的关键操作指引；
 * - 教学文本不得出现品牌与溯源类表述；
 * - 示例线格式由编码器负责，本测试只校验文本层指引存在。
 */
import { buildDialectSystemSection } from '../encoder';
import type { DialectId } from '../types';

/** 触发系统提示段的最小工具集（名称需满足工具名白名单） */
const TOOLS = [{ name: 'read_file', description: '读取文件', parameters: { type: 'object' } }];

/** 各方言需出现的关键指引片段 */
const EXPECTED: ReadonlyArray<readonly [DialectId, readonly string[]]> = [
  ['anthropic', ['<invoke>', '<parameter>', '<tool_response>']],
  ['qwen', ['调用块', '结束标签', '不要自行输出结果块']],
  ['hermes', ['调用块', '结束标签', '不要自行输出结果块']],
  ['llama', ['调用块', '结束标签', '不要自行输出结果块']],
  ['phi', ['调用块', '结束标签', '不要自行输出结果块']],
  ['deepseek', ['私有推理', '输出令牌']],
  ['glm', ['<arg_key>', '<arg_value>']],
  ['kimi', ['functions.NAME:INDEX', 'INDEX']],
  ['minimax', ['<minimax:tool_call>', '<parameter>', '<function_results>']],
  ['harmony', ['<|channel|>', '<|call|>', 'functions.函数名']],
  ['gemini', ['tool_code', 'default_api', 'tool_outputs']],
];

/** 品牌与溯源禁用词 */
const FORBIDDEN = [
  'OMP',
  'oh-my-pi',
  'Oh My Pi',
  'cherry',
  'clawx',
  'omp://',
  '同步自',
  '移植自',
  '摘自',
  '照搬',
  '参照',
  '对标',
  '对齐',
  '基准',
  '原版',
  '参考实现',
];

describe('方言教学文本契约', () => {
  for (const [dialect, needles] of EXPECTED) {
    it(`${dialect} 系统提示段含关键指引`, () => {
      const section = buildDialectSystemSection(TOOLS, dialect);
      for (const needle of needles) {
        expect(section).toContain(needle);
      }
    });

    it(`${dialect} 系统提示段无品牌与溯源表述`, () => {
      const section = buildDialectSystemSection(TOOLS, dialect);
      for (const word of FORBIDDEN) {
        expect(section).not.toContain(word);
      }
    });
  }
});
