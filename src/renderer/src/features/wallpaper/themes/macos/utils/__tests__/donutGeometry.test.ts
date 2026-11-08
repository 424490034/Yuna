/**
 * 桌面拖入转换圆盘几何测试
 * 覆盖：极坐标、扇区路径、切片角度、子环扇形、定位钳制、分类中文名
 */

import {
  DONUT_CLAMP_RADIUS,
  DONUT_MIN_SUB_WIDTH,
  DONUT_VISUAL_RADIUS,
  categoryCaption,
  categoryDisplayLabel,
  clampDonutCenter,
  polarPoint,
  sliceMidAngle,
  sliceSpan,
  subMidAngle,
  subSpan,
  wedgePath,
} from '../donutGeometry'

describe('polarPoint', () => {
  it('12 点方向在圆心正上方', () => {
    const point = polarPoint({ cx: 100, cy: 100, radius: 50, angle: 0 })
    expect(point.x).toBeCloseTo(100)
    expect(point.y).toBeCloseTo(50)
  })

  it('3 点方向在圆心正右方', () => {
    const point = polarPoint({ cx: 100, cy: 100, radius: 50, angle: Math.PI / 2 })
    expect(point.x).toBeCloseTo(150)
    expect(point.y).toBeCloseTo(100)
  })
})

describe('wedgePath', () => {
  it('生成包含内外弧的闭合路径', () => {
    const path = wedgePath({
      cx: 200,
      cy: 200,
      innerRadius: 60,
      outerRadius: 150,
      midAngle: 0,
      span: (Math.PI * 2) / 5,
      gap: 3,
    })
    expect(path.startsWith('M ')).toBe(true)
    expect(path).toContain(' A ')
    expect(path.endsWith(' Z')).toBe(true)
  })

  it('单切片铺满一圈时使用大弧', () => {
    const path = wedgePath({
      cx: 200,
      cy: 200,
      innerRadius: 60,
      outerRadius: 150,
      midAngle: 0,
      span: Math.PI * 2,
      gap: 3,
    })
    expect(path).toContain(' 1 1 ')
    expect(path).toContain(' 1 0 ')
  })
})

describe('sliceSpan / sliceMidAngle', () => {
  it('均分一圈并顺时针排列', () => {
    expect(sliceSpan(4)).toBeCloseTo(Math.PI / 2)
    expect(sliceMidAngle(0, 4)).toBeCloseTo(0)
    expect(sliceMidAngle(1, 4)).toBeCloseTo(Math.PI / 2)
  })
})

describe('subSpan / subMidAngle', () => {
  it('子环切片保证最小宽度', () => {
    const span = subSpan((Math.PI * 2) / 5, 3, 190)
    expect(span * 190).toBeGreaterThanOrEqual(DONUT_MIN_SUB_WIDTH - 0.01)
  })

  it('子环切片最多铺满一圈', () => {
    const span = subSpan((Math.PI * 2) / 5, 28, 190)
    expect(span).toBeCloseTo((Math.PI * 2) / 28)
  })

  it('子环以父分类中心角为中心扇开', () => {
    const span = 0.6
    const mids = [0, 1, 2].map((index) => subMidAngle({ parentMid: 1.2, index, count: 3, span }))
    expect(mids[1]).toBeCloseTo(1.2)
    expect(mids[0]).toBeLessThan(mids[1])
    expect(mids[2]).toBeGreaterThan(mids[1])
  })
})

describe('clampDonutCenter', () => {
  it('钳制半径覆盖子环标签与外弹范围', () => {
    expect(DONUT_CLAMP_RADIUS).toBeGreaterThanOrEqual(DONUT_VISUAL_RADIUS)
  })

  it('正常位置保持落点', () => {
    const center = clampDonutCenter({
      x: 800,
      y: 500,
      radius: 234,
      viewportWidth: 1920,
      viewportHeight: 1080,
    })
    expect(center).toEqual({ x: 800, y: 500 })
  })

  it('靠近边缘时向内钳制', () => {
    const center = clampDonutCenter({
      x: 10,
      y: 1070,
      radius: 234,
      viewportWidth: 1920,
      viewportHeight: 1080,
    })
    expect(center.x).toBe(246)
    expect(center.y).toBe(834)
  })

  it('视口小于圆盘时居中', () => {
    const center = clampDonutCenter({
      x: 10,
      y: 10,
      radius: 234,
      viewportWidth: 300,
      viewportHeight: 300,
    })
    expect(center).toEqual({ x: 150, y: 150 })
  })
})

describe('categoryDisplayLabel / categoryCaption', () => {
  it('已知分类返回中文名', () => {
    expect(categoryDisplayLabel('image')).toBe('图片')
    expect(categoryDisplayLabel('pdf')).toBe('PDF')
  })

  it('未知分类回退首字母大写', () => {
    expect(categoryDisplayLabel('custom')).toBe('Custom')
    expect(categoryDisplayLabel('')).toBe('其他')
  })

  it('分类副文案显示格式数量', () => {
    expect(categoryCaption(28)).toBe('28 个')
  })
})
