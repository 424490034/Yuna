function toRadians(degree: number): number {
  return degree * (Math.PI / 180);
}

type LongitudeAndLatitude = {
  longitude: number | string;
  latitude: number | string;
};

type CalculateDistanceProps = {
  first: LongitudeAndLatitude;
  end: LongitudeAndLatitude;
  config?: {
    isInteger?: boolean;
  };
};

export function calculateDistance({
  first,
  end,
  config = {},
}: CalculateDistanceProps): number {
  const { latitude: lat1, longitude: lon1 } = first;

  const { latitude: lat2, longitude: lon2 } = end;

  const { isInteger } = config;

  // info 将经度和纬度转换为弧度
  const lat1Rad = toRadians(+lat1);
  const lon1Rad = toRadians(+lon1);
  const lat2Rad = toRadians(+lat2);
  const lon2Rad = toRadians(+lon2);

  // info 应用球面余弦定理计算距离
  const deltaLon = lon2Rad - lon1Rad;
  const centralAngle = Math.acos(
    Math.sin(lat1Rad) * Math.sin(lat2Rad) +
      Math.cos(lat1Rad) * Math.cos(lat2Rad) * Math.cos(deltaLon)
  );

  // info 地球半径（平均值，单位：千米）
  const radius = 6371.0;

  // info 计算距离（单位：千米）
  const distance = radius * centralAngle;

  return isInteger ? Math.floor(distance) : distance;
}

//   // 示例坐标为纽约和洛杉矶的经纬度
//   const lat1: number = 40.7128;
//   const lon1: number = -74.0060;
//   const lat2: number = 34.0522;
//   const lon2: number = -118.2437;

//   const distance: number = calculateDistance(lat1, lon1, lat2, lon2);
//   console.log(distance);  // 输出：3934.308867129732
