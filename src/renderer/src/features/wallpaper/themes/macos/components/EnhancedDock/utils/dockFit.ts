// info Dock自适应尺寸计算入参
export type DockFitParams = {
  preferredTileSize: number;
  minTileSize: number;
  availableMainSize: number;
  fullMainSize: number;
};

// info Dock自适应尺寸计算结果
export type DockFitResult = {
  tileSize: number;
  scale: number;
};

// info 根据主轴可用空间计算Dock图标尺寸与整体缩放比例
export const fitDockTileSize = ({
  preferredTileSize,
  minTileSize,
  availableMainSize,
  fullMainSize,
}: DockFitParams): DockFitResult => {
  // info 基准尺寸非法时保持原始尺寸，避免产生无效布局
  if (!Number.isFinite(preferredTileSize) || preferredTileSize <= 0) {
    return { tileSize: preferredTileSize, scale: 1 };
  }

  // info 测量尚未就绪或空间充足时不收缩
  if (
    !Number.isFinite(availableMainSize) ||
    availableMainSize <= 0 ||
    !Number.isFinite(fullMainSize) ||
    fullMainSize <= 0 ||
    fullMainSize <= availableMainSize
  ) {
    return { tileSize: preferredTileSize, scale: 1 };
  }

  // info 图标尺寸按可用空间等比收缩，并限制在最小尺寸与基准尺寸之间
  const minTile = Math.min(
    preferredTileSize,
    Math.max(0, Number.isFinite(minTileSize) ? minTileSize : 0),
  );
  const fittedTile = preferredTileSize * (availableMainSize / fullMainSize);
  const tileSize = Math.min(
    preferredTileSize,
    Math.max(minTile, fittedTile),
  );

  return {
    tileSize,
    scale: tileSize / preferredTileSize,
  };
};
