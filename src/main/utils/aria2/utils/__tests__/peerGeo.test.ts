import axios from 'axios';
import {
  isPublicPeerIp,
  lookupPeerGeo,
  lookupPeerGeoBatch,
} from '../peerGeo';

jest.mock('axios');

/** axios mock 类型 */
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('isPublicPeerIp', () => {
  it('区分公网与局域网地址', () => {
    expect(isPublicPeerIp('8.8.8.8')).toBe(true);
    expect(isPublicPeerIp('192.168.1.2')).toBe(false);
    expect(isPublicPeerIp('10.0.0.1')).toBe(false);
    expect(isPublicPeerIp('::1')).toBe(false);
  });
});

describe('lookupPeerGeo', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('解析国家信息并缓存结果', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { success: true, country: 'Japan', country_code: 'JP' },
    });

    await expect(lookupPeerGeo('1.1.1.1')).resolves.toMatchObject({
      ip: '1.1.1.1',
      country: 'Japan',
      countryCode: 'JP',
      error: '',
    });
    await lookupPeerGeo('1.1.1.1');
    expect(mockedAxios.get).toHaveBeenCalledTimes(1);
  });

  it('局域网地址不发请求', async () => {
    await expect(lookupPeerGeo('192.168.1.2')).resolves.toMatchObject({
      error: '非公网地址',
    });
    expect(mockedAxios.get).not.toHaveBeenCalled();
  });

  it('批量查询保持输入顺序', async () => {
    mockedAxios.get.mockImplementation((url: string) =>
      Promise.resolve({
        data: {
          success: true,
          country: url.includes('2.2.2.2') ? 'B' : 'A',
          country_code: url.includes('2.2.2.2') ? 'BB' : 'AA',
        },
      }),
    );

    const results = await lookupPeerGeoBatch(['3.3.3.3', '2.2.2.2']);
    expect(results.map((item) => item.countryCode)).toEqual(['AA', 'BB']);
  });
});
