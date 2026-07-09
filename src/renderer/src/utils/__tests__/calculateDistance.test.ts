import { calculateDistance } from '../calculateDistance';

describe('calculateDistance', () => {
  it('期望返回计算后的直线距离,当传入2个对比经纬度时', () => {
    const result = calculateDistance({
      first: {
        longitude: -74.006,
        latitude: 40.7128,
      },
      end: {
        longitude: -118.2437,
        latitude: 34.0522,
      },
      config: {
        isInteger: true,
      },
    });

    expect(result).toBe(3935);
  });

  it('期望返回计算后的直线距离为0,当传入2个一样经纬度时', () => {
    const result = calculateDistance({
      first: {
        longitude: -74.006,
        latitude: 40.7128,
      },
      end: {
        longitude: -74.006,
        latitude: 40.7128,
      },
    });

    expect(result).toBe(0);
  });
});
