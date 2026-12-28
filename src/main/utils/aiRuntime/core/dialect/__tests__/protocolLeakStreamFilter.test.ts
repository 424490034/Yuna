/** 模型正文协议泄漏流式过滤：DSML 块、句首控制标记与跨增量残缺前缀。 */
import {
  createProtocolLeakFilter,
  stripProtocolLeaks,
  type ProtocolLeakKind,
} from '../protocolLeakStreamFilter';

const DSML_CALL =
  '<\uFF5CDSML\uFF5Ccalls> <\uFF5CDSML\uFF5Cinvoke name="bash"> <\uFF5CDSML\uFF5Cparameter name="command" string="true">pwd</\uFF5CDSML\uFF5Cparameter> </\uFF5CDSML\uFF5Cinvoke> </\uFF5CDSML\uFF5Ccalls>';

describe('protocolLeakStreamFilter', () => {
  it('剥离完整 DSML 调用块并保留前后正文', () => {
    const input = `前文\n${DSML_CALL}\n后文`;
    expect(stripProtocolLeaks(input)).toBe('前文\n\n后文');
  });

  it('兼容半角竖线、空格写法与旧式 DSML 标记', () => {
    const halfWidth = '< | DSML | calls>< | DSML | invoke name="read"></ | DSML | invoke></ | DSML | calls>';
    expect(stripProtocolLeaks(`a${halfWidth}b`)).toBe('ab');
    expect(stripProtocolLeaks('x<｜DSML｜tool_calls>y')).toBe('x');
  });

  it('按增量拆分到任意字符都能剥干净', () => {
    const input = `开头${DSML_CALL}结尾`;
    const filter = createProtocolLeakFilter();
    let output = '';
    for (const char of input) {
      output += filter.push(char);
    }
    output += filter.flush();
    expect(output).toBe('开头结尾');
  });

  it('剥离句首控制标记且不吞掉后续正常正文', () => {
    const input = '<\uFF5Cbegin_of_sentence\uFF5C>\n\n<｜begin▁of▁sentence｜>你好<｜end_of_sentence｜>';
    expect(stripProtocolLeaks(input)).toBe('\n\n你好');
  });

  it('流结束时丢弃未闭合 DSML 块与残缺泄漏前缀', () => {
    const filter = createProtocolLeakFilter();
    const output = filter.push('正文<\uFF5CDSML\uFF5Ccalls> <\uFF5CDSML\uFF5Cinvoke name="bash">half') + filter.flush();
    expect(output).toBe('正文');

    const partial = createProtocolLeakFilter();
    expect(partial.push('你好<｜begin_of_sent') + partial.flush()).toBe('你好');
  });

  it('普通尖括号文本与 HTML 标签保持原样', () => {
    expect(stripProtocolLeaks('a < b && <div>ok</div>')).toBe('a < b && <div>ok</div>');
  });

  it('检出泄漏时回调类型且不因回调异常中断文本', () => {
    const kinds: ProtocolLeakKind[] = [];
    const output = stripProtocolLeaks(`<｜begin_of_sentence｜>${DSML_CALL}文本`, {
      onLeak: (kind) => {
        kinds.push(kind);
        if (kind === 'dsml-block') {
          throw new Error('observer failed');
        }
      },
    });
    expect(output).toBe('文本');
    expect(kinds).toContain('control-token');
    expect(kinds).toContain('dsml-block');
  });
});
