import { Bounds, HistoryItemSource, HistoryItemType, Point } from '../types'

/** 命中检测结果 */
export interface HitTestResult {
  /** 是否命中 */
  hit: boolean
}

/** 矩形命中检测 - AABB包围盒 */
export function hitTestRectangle(
  action: HistoryItemSource<{ x1: number; y1: number; x2: number; y2: number }, unknown>,
  point: Point,
): boolean {
  const distance = action.editHistory.reduce(
    (dist, { data }) => ({
      x: dist.x + (data as { x2: number; x1: number; y2: number; y1: number }).x2 - (data as { x2: number; x1: number; y2: number; y1: number }).x1,
      y: dist.y + (data as { x2: number; x1: number; y2: number; y1: number }).y2 - (data as { x2: number; x1: number; y2: number; y1: number }).y1,
    }),
    { x: 0, y: 0 },
  )

  const { x1, y1, x2, y2 } = action.data
  const left = Math.min(x1, x2) + distance.x
  const top = Math.min(y1, y2) + distance.y
  const right = Math.max(x1, x2) + distance.x
  const bottom = Math.max(y1, y2) + distance.y

  return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom
}

/** 椭圆命中检测 - 椭圆方程 */
export function hitTestEllipse(
  action: HistoryItemSource<{ x1: number; y1: number; x2: number; y2: number }, unknown>,
  point: Point,
): boolean {
  const distance = action.editHistory.reduce(
    (dist, { data }) => ({
      x: dist.x + (data as { x2: number; x1: number; y2: number; y1: number }).x2 - (data as { x2: number; x1: number; y2: number; y1: number }).x1,
      y: dist.y + (data as { x2: number; x1: number; y2: number; y1: number }).y2 - (data as { x2: number; x1: number; y2: number; y1: number }).y1,
    }),
    { x: 0, y: 0 },
  )

  const { x1, y1, x2, y2 } = action.data
  const cx = (x1 + x2) / 2 + distance.x
  const cy = (y1 + y2) / 2 + distance.y
  const rx = Math.abs(x2 - x1) / 2
  const ry = Math.abs(y2 - y1) / 2

  if (rx === 0 || ry === 0) return false
  const dx = point.x - cx
  const dy = point.y - cy
  return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1
}

/** 计算点到线段的距离 */
function pointToSegmentDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const lenSq = dx * dx + dy * dy

  if (lenSq === 0) {
    return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2)
  }

  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq
  t = Math.max(0, Math.min(1, t))

  const projX = x1 + t * dx
  const projY = y1 + t * dy
  return Math.sqrt((px - projX) ** 2 + (py - projY) ** 2)
}

/** 箭头命中检测 - 线段距离 */
export function hitTestArrow(
  action: HistoryItemSource<{ x1: number; y1: number; x2: number; y2: number }, unknown>,
  point: Point,
): boolean {
  const distance = action.editHistory.reduce(
    (dist, { data }) => ({
      x: dist.x + (data as { x2: number; x1: number; y2: number; y1: number }).x2 - (data as { x2: number; x1: number; y2: number; y1: number }).x1,
      y: dist.y + (data as { x2: number; x1: number; y2: number; y1: number }).y2 - (data as { x2: number; x1: number; y2: number; y1: number }).y1,
    }),
    { x: 0, y: 0 },
  )

  const { x1, y1, x2, y2 } = action.data
  const threshold = 8
  return pointToSegmentDistance(
    point.x, point.y,
    x1 + distance.x, y1 + distance.y,
    x2 + distance.x, y2 + distance.y,
  ) <= threshold
}

/** 画笔命中检测 - 路径包围盒预筛选 + 线段距离精确检测 */
export function hitTestBrush(
  action: HistoryItemSource<{ points: Point[] }, unknown>,
  point: Point,
): boolean {
  const distance = action.editHistory.reduce(
    (dist, { data }) => ({
      x: dist.x + (data as { x2: number; x1: number; y2: number; y1: number }).x2 - (data as { x2: number; x1: number; y2: number; y1: number }).x1,
      y: dist.y + (data as { x2: number; x1: number; y2: number; y1: number }).y2 - (data as { x2: number; x1: number; y2: number; y1: number }).y1,
    }),
    { x: 0, y: 0 },
  )

  const { points } = action.data
  if (points.length === 0) return false

  const threshold = 8
  for (let i = 0; i < points.length - 1; i++) {
    const d = pointToSegmentDistance(
      point.x, point.y,
      points[i].x + distance.x, points[i].y + distance.y,
      points[i + 1].x + distance.x, points[i + 1].y + distance.y,
    )
    if (d <= threshold) return true
  }
  return false
}

/** 文本命中检测 - measureText缓存边界 */
export function hitTestText(
  action: HistoryItemSource<{ size: number; color: string; fontFamily: string; x: number; y: number; text: string }, unknown>,
  point: Point,
  ctx: CanvasRenderingContext2D,
): boolean {
  const distance = action.editHistory.reduce(
    (dist, { data }) => ({
      x: dist.x + (data as { x2: number; x1: number; y2: number; y1: number }).x2 - (data as { x2: number; x1: number; y2: number; y1: number }).x1,
      y: dist.y + (data as { x2: number; x1: number; y2: number; y1: number }).y2 - (data as { x2: number; x1: number; y2: number; y1: number }).y1,
    }),
    { x: 0, y: 0 },
  )

  const { size, fontFamily, x, y, text } = action.data
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.font = `${size}px ${fontFamily}`

  let maxWidth = 0
  let totalHeight = 0
  text.split('\n').forEach((line) => {
    const measured = ctx.measureText(line)
    if (maxWidth < measured.width) {
      maxWidth = measured.width
    }
    totalHeight += size
  })

  const left = x + distance.x
  const top = y + distance.y
  const right = left + maxWidth
  const bottom = top + totalHeight

  return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom
}

/** 马赛克命中检测 - AABB包围盒(含editHistory偏移) */
export function hitTestMosaic(
  action: HistoryItemSource<{ tiles: Array<{ x: number; y: number }>; size: number }, unknown>,
  point: Point,
): boolean {
  const distance = action.editHistory.reduce(
    (dist, { data }) => ({
      x: dist.x + (data as { x2: number; x1: number; y2: number; y1: number }).x2 - (data as { x2: number; x1: number; y2: number; y1: number }).x1,
      y: dist.y + (data as { x2: number; x1: number; y2: number; y1: number }).y2 - (data as { x2: number; x1: number; y2: number; y1: number }).y1,
    }),
    { x: 0, y: 0 },
  )

  const { tiles, size } = action.data
  if (tiles.length === 0) return false

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  tiles.forEach((tile) => {
    const tileLeft = tile.x - size / 2 + distance.x
    const tileTop = tile.y - size / 2 + distance.y
    const tileRight = tile.x + size / 2 + distance.x
    const tileBottom = tile.y + size / 2 + distance.y
    if (tileLeft < minX) minX = tileLeft
    if (tileTop < minY) minY = tileTop
    if (tileRight > maxX) maxX = tileRight
    if (tileBottom > maxY) maxY = tileBottom
  })

  return point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY
}

/** 使用数学方法进行命中检测(替代旧的像素级检测) */
export function mathHitTest(
  bounds: Bounds,
  history: { index: number; stack: Array<HistoryItemSource<unknown, unknown>> },
  point: Point,
  ctx: CanvasRenderingContext2D,
): HistoryItemSource<unknown, unknown> | undefined {
  const stack = history.stack.slice(0, history.index + 1)
  const reversedStack = [...stack].reverse()

  return reversedStack.find((item) => {
    if (item.type !== HistoryItemType.Source) return false

    switch (item.name) {
      case 'Rectangle':
        return hitTestRectangle(item as HistoryItemSource<{ x1: number; y1: number; x2: number; y2: number }, unknown>, point)
      case 'Ellipse':
        return hitTestEllipse(item as HistoryItemSource<{ x1: number; y1: number; x2: number; y2: number }, unknown>, point)
      case 'Arrow':
        return hitTestArrow(item as HistoryItemSource<{ x1: number; y1: number; x2: number; y2: number }, unknown>, point)
      case 'Brush':
        return hitTestBrush(item as HistoryItemSource<{ points: Point[] }, unknown>, point)
      case 'Text':
        return hitTestText(
          item as HistoryItemSource<{ size: number; color: string; fontFamily: string; x: number; y: number; text: string }, unknown>,
          point,
          ctx,
        )
      case 'Mosaic':
        return hitTestMosaic(
          item as HistoryItemSource<{ tiles: Array<{ x: number; y: number }>; size: number }, unknown>,
          point,
        )
      default:
        return false
    }
  })
}
