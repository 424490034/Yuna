import axios from 'axios';
import { fetchBtTrackerSourceResults } from '../tracker';

jest.mock('axios');

/** axios mock 类型 */
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('fetchBtTrackerSourceResults', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('逐源返回抓取数量与错误信息', async () => {
    mockedAxios.get.mockImplementation((url: string) => {
      if (url.includes('ok.txt')) {
        return Promise.resolve({
          data: 'udp://a.example:80/announce\nudp://b.example:80/announce\n',
        });
      }
      return Promise.reject(new Error('network down'));
    });

    const results = await fetchBtTrackerSourceResults([
      'https://cdn.example/ok.txt',
      'https://cdn.example/fail.txt',
    ]);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      source: 'https://cdn.example/ok.txt',
      success: true,
      trackerCount: 2,
      error: '',
    });
    expect(results[1]).toMatchObject({
      source: 'https://cdn.example/fail.txt',
      success: false,
      trackerCount: 0,
      error: 'network down',
    });
  });

  it('空来源直接返回空数组', async () => {
    const results = await fetchBtTrackerSourceResults([]);
    expect(results).toEqual([]);
    expect(mockedAxios.get).not.toHaveBeenCalled();
  });
});
