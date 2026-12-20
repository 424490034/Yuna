import { truncateText } from '../../utils/webFetchUtils';

describe('webFetchUtils.truncateText', () => {
  it('字符上限落在代理对中间时不劈开字符', () => {
    expect(truncateText('ab😀cd', 3)).toEqual({ text: 'ab', truncated: true });
  });
});
