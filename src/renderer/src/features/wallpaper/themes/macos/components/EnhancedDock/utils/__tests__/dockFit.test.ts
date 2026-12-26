import { fitDockTileSize } from '../dockFit';

describe('fitDockTileSize', () => {
  it('空间充足时保持基准图标尺寸', () => {
    expect(
      fitDockTileSize({
        preferredTileSize: 64,
        minTileSize: 16,
        availableMainSize: 800,
        fullMainSize: 640,
      }),
    ).toEqual({ tileSize: 64, scale: 1 });
  });

  it('空间不足时按可用主轴空间等比收缩', () => {
    const result = fitDockTileSize({
      preferredTileSize: 64,
      minTileSize: 16,
      availableMainSize: 385,
      fullMainSize: 700,
    });

    expect(result.tileSize).toBeCloseTo(35.2);
    expect(result.scale).toBeCloseTo(0.55);
  });

  it('收缩时不会低于最小图标尺寸', () => {
    expect(
      fitDockTileSize({
        preferredTileSize: 64,
        minTileSize: 16,
        availableMainSize: 120,
        fullMainSize: 1200,
      }),
    ).toEqual({ tileSize: 16, scale: 0.25 });
  });

  it('测量值无效或尚未就绪时保持基准尺寸', () => {
    const preferred = {
      preferredTileSize: 64,
      minTileSize: 16,
    };

    expect(
      fitDockTileSize({
        ...preferred,
        availableMainSize: 0,
        fullMainSize: 640,
      }),
    ).toEqual({ tileSize: 64, scale: 1 });
    expect(
      fitDockTileSize({
        ...preferred,
        availableMainSize: 640,
        fullMainSize: Number.NaN,
      }),
    ).toEqual({ tileSize: 64, scale: 1 });
  });

  it('最小尺寸大于基准尺寸时不超过基准尺寸', () => {
    expect(
      fitDockTileSize({
        preferredTileSize: 48,
        minTileSize: 64,
        availableMainSize: 100,
        fullMainSize: 600,
      }),
    ).toEqual({ tileSize: 48, scale: 1 });
  });
});
