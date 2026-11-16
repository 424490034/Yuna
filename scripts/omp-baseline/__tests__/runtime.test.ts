/** 基线就绪文件解析测试。 */
import { parseReadyInfo } from '../runtime';

describe('parseReadyInfo', () => {
  it('读取 servePort 作为 nodeServerPort', () => {
    const info = parseReadyInfo({ pid: 123, cdpPort: 9225, servePort: 18080 });
    expect(info).toEqual({ cdpPort: 9225, pid: 123, nodeServerPort: 18080 });
  });

  it('兼容 nodeServerPort 字段', () => {
    const info = parseReadyInfo({ cdpPort: 9225, nodeServerPort: 18081 });
    expect(info).toEqual({ cdpPort: 9225, nodeServerPort: 18081 });
  });

  it('缺少 cdpPort 时返回 null', () => {
    expect(parseReadyInfo({ servePort: 18080 })).toBeNull();
    expect(parseReadyInfo(null)).toBeNull();
  });
});
