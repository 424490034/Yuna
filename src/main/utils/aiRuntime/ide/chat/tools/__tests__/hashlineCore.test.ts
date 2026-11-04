import { EditProtocolError, parseHashlineHeader, parseLineRef, parseRangePutOp } from '../hashlineCore';

describe('hashlineCore 段头与行锚约束', () => {
  it('只接受 4 位十六进制内容标签', () => {
    expect(parseHashlineHeader('[src/foo.ts#A1B2]')).toEqual({ path: 'src/foo.ts', tag: 'A1B2' });
    expect(parseHashlineHeader('[src/foo.ts#TAG]')).toBeNull();
    expect(parseHashlineHeader('[src/foo.ts#A1B2C]')).toBeNull();
  });

  it('负数装饰不再被误判为行号 1', () => {
    expect(parseLineRef('>160')).toBe(160);
    expect(parseLineRef('+12')).toBe(12);
    expect(() => parseLineRef('-1')).toThrow();
  });

  describe('parseRangePutOp — PUT N.=M: 范围操作头', () => {
    it('标准形状解析（start/end/body）', () => {
      expect(parseRangePutOp('PUT 2.=4:')).toEqual({ start: 2, end: 4, bodyLines: [] });
      expect(parseRangePutOp('PUT 1.=1:')).toEqual({ start: 1, end: 1, bodyLines: [] });
    });

    it('非范围操作头返回 null（交给既有链路）', () => {
      expect(parseRangePutOp('160')).toBeNull();
      expect(parseRangePutOp('2|beta')).toBeNull();
      expect(parseRangePutOp('[a.ts#A1B2]')).toBeNull();
      expect(parseRangePutOp('PUT <3:')).toBeNull();
      expect(parseRangePutOp('')).toBeNull();
    });

    it('乱序范围抛 EditProtocolError（errorKind=out_of_order）', () => {
      try {
        parseRangePutOp('PUT 5.=3:');
        throw new Error('unreachable');
      } catch (err) {
        expect(err).toBeInstanceOf(EditProtocolError);
        const e = err as EditProtocolError;
        expect(e.errorKind).toBe('out_of_order');
        expect(e.message).toContain('5.=3');
        expect(e.message).toContain('PUT 3.=5:');
        expect(e.message).toContain('The value after .=');
      }
    });

    it('带体行解析（+ 前缀剥除）', () => {
      const op = parseRangePutOp('PUT 2.=3:', ['+new one', '+new two']);
      expect(op).toEqual({ start: 2, end: 3, bodyLines: ['new one', 'new two'] });
    });

    it('体行混入非 + 前缀行抛错（errorKind=non_prefixed_body）', () => {
      try {
        parseRangePutOp('PUT 2.=3:', ['+new one', 'old line', '+new two']);
        throw new Error('unreachable');
      } catch (err) {
        const e = err as EditProtocolError;
        expect(e.errorKind).toBe('non_prefixed_body');
        expect(e.message).toContain('+');
      }
    });

    it('解析层不限体行数：越界由范围计划层校验（out_of_range）', () => {
      // 语义：解析层只做形状与乱序校验；替换体行数与文件边界的关系由范围计划层把关
      expect(parseRangePutOp('PUT 2.=3:', ['+a', '+b', '+c'])).toEqual({
        start: 2,
        end: 3,
        bodyLines: ['a', 'b', 'c'],
      });
    });

    it('越界范围抛 EditProtocolError（errorKind=out_of_range）', () => {
      try {
        parseRangePutOp('PUT 0.=2:');
        throw new Error('unreachable');
      } catch (err) {
        const e = err as EditProtocolError;
        expect(e.errorKind).toBe('out_of_range');
      }
    });
  });
});
