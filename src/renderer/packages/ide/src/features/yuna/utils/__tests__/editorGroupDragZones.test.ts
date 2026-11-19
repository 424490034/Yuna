import {
	computeGroupDropRegion,
	GROUP_EDGE_WIDTH_FACTOR,
	GROUP_EDGE_HEIGHT_FACTOR,
	SPLIT_WIDTH_THRESHOLD_FACTOR,
	SPLIT_HEIGHT_THRESHOLD_FACTOR,
} from '../editorGroupDragZones';

/** 标准测试容器尺寸 */
const W = 600;
const H = 300;

describe('editorGroupDragZones 阈值常量', () => {
	it('官方参数原值：编辑器拖拽边缘 10%、组拖拽主方向 30%、split 分界 1/3', () => {
		expect(GROUP_EDGE_WIDTH_FACTOR).toBe(0.1);
		expect(GROUP_EDGE_HEIGHT_FACTOR).toBe(0.1);
		expect(SPLIT_WIDTH_THRESHOLD_FACTOR).toBe(1 / 3);
		expect(SPLIT_HEIGHT_THRESHOLD_FACTOR).toBe(1 / 3);
	});
});

describe('computeGroupDropRegion（preferSplitVertically=true）', () => {
	it('中央 merge 区（边缘 10% 内部）：返回 center（组间移动/合并）', () => {
		const r = computeGroupDropRegion({ x: W / 2, y: H / 2 }, { width: W, height: H }, true, true, false);
		expect(r).toEqual({ region: 'center', splitDirection: null });
	});

	it('左缘（x < 1/3 宽）：split left，overlay 区块=左半区', () => {
		const r = computeGroupDropRegion({ x: 50, y: H / 2 }, { width: W, height: H }, true, true, false);
		expect(r).toEqual({ region: 'left', splitDirection: 'left' });
	});

	it('右缘（x > 2/3 宽）：split right，overlay 区块=右半区', () => {
		const r = computeGroupDropRegion({ x: W - 50, y: H / 2 }, { width: W, height: H }, true, true, false);
		expect(r).toEqual({ region: 'right', splitDirection: 'right' });
	});

	it('中央带上半（y < 高度/2 且在 1/3 宽带内）：split up，overlay=上半区', () => {
		const r = computeGroupDropRegion({ x: W / 2, y: 30 }, { width: W, height: H }, true, true, false);
		expect(r).toEqual({ region: 'up', splitDirection: 'up' });
	});

	it('中央带下半：split down，overlay=下半区', () => {
		const r = computeGroupDropRegion({ x: W / 2, y: H - 30 }, { width: W, height: H }, true, true, false);
		expect(r).toEqual({ region: 'down', splitDirection: 'down' });
	});

	it('组拖拽时 center 门槛扩到 30%：x=0.25W 出 center 带按 1/3 分界判 left', () => {
		// 组拖拽水平 center 门槛=30%W=180：x=150 出带 → split 判定 x<200 → left（组拖拽更易触发拆分）
		const r = computeGroupDropRegion({ x: W * 0.25, y: H / 2 }, { width: W, height: H }, true, true, true);
		expect(r).toEqual({ region: 'left', splitDirection: 'left' });
	});

	it('编辑器拖拽时 center 门槛仅 10%：x=0.25W 在 center 带内判 center', () => {
		const r = computeGroupDropRegion({ x: W * 0.25, y: H / 2 }, { width: W, height: H }, true, true, false);
		expect(r).toEqual({ region: 'center', splitDirection: null });
	});

	it('组拖拽正交方向保持 10%（x=0.5W、y=20 在垂直排除区外命中 up）', () => {
		const r = computeGroupDropRegion({ x: W * 0.5, y: 20 }, { width: W, height: H }, true, true, true);
		expect(r.splitDirection).toBe('up');
	});

	it('禁用拆分（splitOnDragAndDrop=false）：恒 center（整组移动）', () => {
		const r = computeGroupDropRegion({ x: 20, y: 20 }, { width: W, height: H }, true, false, false);
		expect(r).toEqual({ region: 'center', splitDirection: null });
	});
});

describe('computeGroupDropRegion（preferSplitVertically=false）', () => {
	it('上缘（y < 1/3 高）：split up', () => {
		const r = computeGroupDropRegion({ x: W / 2, y: 30 }, { width: W, height: H }, false, true, false);
		expect(r).toEqual({ region: 'up', splitDirection: 'up' });
	});

	it('下缘（y > 2/3 高）：split down', () => {
		const r = computeGroupDropRegion({ x: W / 2, y: H - 30 }, { width: W, height: H }, false, true, false);
		expect(r).toEqual({ region: 'down', splitDirection: 'down' });
	});

	it('中部水平带左端排除区外（x < 10% 宽）：split left', () => {
		const r = computeGroupDropRegion({ x: 50, y: H / 2 }, { width: W, height: H }, false, true, false);
		expect(r).toEqual({ region: 'left', splitDirection: 'left' });
	});

	it('中部水平带右端排除区外（x > 90% 宽）：split right', () => {
		const r = computeGroupDropRegion({ x: W - 50, y: H / 2 }, { width: W, height: H }, false, true, false);
		expect(r).toEqual({ region: 'right', splitDirection: 'right' });
	});

	it('组拖拽时偏好方向排除区扩到 30%：x=0.25W 落入排除区判 center', () => {
		// preferHorizontal 组拖拽水平排除区=30%W=180：x=150 在排除区内 → 与垂直排除区交集 → center
		const r = computeGroupDropRegion({ x: W * 0.25, y: H / 2 }, { width: W, height: H }, false, true, true);
		expect(r.region).toBe('center');
	});});

describe('computeGroupDropRegion（Alt 反转）', () => {
	it('Alt 按住反转拆分偏好：preferHorizontal 原判 up 反转为 left', () => {
		// x=100,y=20：反转前 preferHorizontal → y<1/3 高 → up；反转后 preferVertical → x<1/3 宽 → left
		const noToggle = computeGroupDropRegion({ x: 100, y: 20 }, { width: W, height: H }, false, true, false);
		expect(noToggle.splitDirection).toBe('up');
		const toggled = computeGroupDropRegion({ x: 100, y: 20 }, { width: W, height: H }, false, true, false, true);
		expect(toggled.splitDirection).toBe('left');
	});

	it('Alt 反转 center 不受影响', () => {
		const r = computeGroupDropRegion({ x: W / 2, y: H / 2 }, { width: W, height: H }, true, true, false, true);
		expect(r.region).toBe('center');
	});
});

describe('overlay offset（标题栏高度扣除）', () => {
	it('有 tabs 时命中判定基于扣除标题高度后的区域', () => {
		// offsetHeight=35：容器高度判定域为 300-35=265；y=280 落在判定域下方边缘 → down
		const r = computeGroupDropRegion(
			{ x: W / 2, y: 280 },
			{ width: W, height: H },
			true,
			true,
			false,
			false,
			35
		);
		expect(r.splitDirection).toBe('down');
	});
});

describe('GroupDropRegion 与 splitDirection 一致性', () => {
	it('region 非 center 时 splitDirection 必有值', () => {
		const cases: Array<[number, number]> = [
			[10, H / 2],
			[W - 10, H / 2],
			[W / 2, 10],
			[W / 2, H - 10],
		];
		for (const [x, y] of cases) {
			const r = computeGroupDropRegion({ x, y }, { width: W, height: H }, true, true, false);
			expect(r.region === 'center' ? r.splitDirection === null : r.splitDirection !== null).toBe(true);		}
	});
});
