import { stringReplace } from '../stringReplace';

describe('字符串组装函数测试', () => {
  it('期望返回组装后的url字符串,当进行url模板拼接时', () => {
    const result = stringReplace('/user/:id/account/:name/carrier/:phone', {
      id: 'TEST_COMPANY_001',
      name: '测试公司A',
      phone: '13800000000',
    });

    expect(result).toBe(
      '/user/TEST_COMPANY_001/account/测试公司A/carrier/13800000000'
    );
  });

  it('期望返回自定义匹配后的字符串,当需要进行指定字符规则替换时', () => {
    const result = stringReplace(
      '这里有@word句话,我也不知道有多少字,但我想应该有@total个,你说呢,@name',
      {
        word: '很多很多',
        total: 2,
        name: '郭淮',
      },
      '@'
    );

    expect(result).toBe(
      '这里有很多很多句话,我也不知道有多少字,但我想应该有2个,你说呢,郭淮'
    );
  });
});
