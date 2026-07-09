import { LogicFuncProps } from '../../router';
import { screen } from 'electron';
import { enumerateWindows } from '../../../native/capture';

export type ScreenshotWindowsRequest = {
  displayId?: number;
};

export type ScreenshotWindowRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
};

export type ScreenshotWindowsResponse = {
  display: Electron.Display;
  windows: ScreenshotWindowRect[];
};

type ScreenshotWindowsProps = LogicFuncProps<
  ScreenshotWindowsResponse,
  ScreenshotWindowsRequest
>;

export default async function ({ requestBody }: ScreenshotWindowsProps) {
  const { displayId } = (requestBody?.body ?? {}) as ScreenshotWindowsRequest;

  const cursorPoint = screen.getCursorScreenPoint();
  const nearestDisplay = screen.getDisplayNearestPoint(cursorPoint);
  const display =
    typeof displayId === 'number'
      ? screen.getAllDisplays().find((d) => d.id === displayId) ||
        nearestDisplay
      : nearestDisplay;

  let windows: ScreenshotWindowRect[] = [];
  try {
    const arr = enumerateWindows(display.id, {
      boundsX: display.bounds.x,
      boundsY: display.bounds.y,
      boundsW: display.bounds.width,
      boundsH: display.bounds.height,
    });
    if (Array.isArray(arr)) {
      const s = display.scaleFactor || 1;
      const all = arr
        .map((w) => ({
          x: Math.round(w.x / s),
          y: Math.round(w.y / s),
          width: Math.round(w.width / s),
          height: Math.round(w.height / s),
          z: w.z,
          tool: !!w.tool,
          title: w.title || '',
          cls: w.cls || '',
          app: !!w.app,
        }))
        .filter((w) => w.width >= 10 && w.height >= 10);
      const denyCls = new Set<string>([
        'Progman',
        'WorkerW',
        'Shell_TrayWnd',
        'TrayNotifyWnd',
        'SysShadow',
      ]);
      const denyTitles = new Set<string>([
        '开始',
        '返回',
        'Windows Shell Experience 主机',
      ]);
      const afterCls = all.filter((w) => !denyCls.has(w.cls));
      const afterTitle = afterCls.filter((w) => !denyTitles.has(w.title));
      const dispArea = display.workArea || display.bounds;
      const maxW = dispArea.width;
      const maxH = dispArea.height;
      const afterArea = afterTitle.filter(
        (w) => !(w.width >= maxW && w.height >= maxH && !w.app),
      );
      const visible = filterFullyOccluded(afterArea).filter(
        (w) => !w.tool && (w.app || (!!w.title && w.title.trim().length > 0)),
      );
      let final = visible;
      if (final.length === 0) {
        final = afterArea.filter(
          (w) => !w.tool && !!w.title && w.title.trim().length > 0,
        );
      }
      if (final.length === 0) {
        final = afterArea.filter((w) => !w.tool);
      }
      windows = final.map((w) => ({
        x: w.x,
        y: w.y,
        width: w.width,
        height: w.height,
        z: w.z,
        title: w.title,
      }));
      console.log(
        '[ScreenshotWindows] display',
        display.id,
        'windows',
        windows.length,
      );
    }
  } catch { /* noop */ }

  return { display, windows };
}

function filterFullyOccluded(
  list: Array<
    ScreenshotWindowRect & { tool?: boolean; title?: string; app?: boolean }
  >,
): Array<
  ScreenshotWindowRect & { tool?: boolean; title?: string; app?: boolean }
> {
  const sorted = [...list].sort((a, b) => a.z - b.z); // z 小在前（顶层）
  const result: Array<
    ScreenshotWindowRect & { tool?: boolean; title?: string; app?: boolean }
  > = [];
  for (const r of sorted) {
    const coversForOcclusion = sorted.filter(
      (w) => w.z < r.z && !!w.title && w.title.trim().length > 0,
    );
    const covered = isFullyCoveredByUnion(r, coversForOcclusion);
    if (!covered) result.push(r);
  }
  return result;
}

function isFullyCoveredByUnion(
  rect: ScreenshotWindowRect,
  covers: Array<ScreenshotWindowRect & { tool?: boolean }>,
): boolean {
  const clipped = covers
    .map((c) => clipToRect(c, rect))
    .filter((c) => c !== null) as ScreenshotWindowRect[];
  if (clipped.length === 0) return false;
  const areaUnion = unionArea(clipped);
  const areaR = rect.width * rect.height;
  const epsilon = Math.max(1, Math.floor(areaR * 0.001));
  return areaUnion + epsilon >= areaR;
}

function clipToRect(
  a: ScreenshotWindowRect,
  r: ScreenshotWindowRect,
): ScreenshotWindowRect | null {
  const x1 = Math.max(a.x, r.x);
  const y1 = Math.max(a.y, r.y);
  const x2 = Math.min(a.x + a.width, r.x + r.width);
  const y2 = Math.min(a.y + a.height, r.y + r.height);
  if (x2 <= x1 || y2 <= y1) return null;
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1, z: a.z };
}

function unionArea(rects: ScreenshotWindowRect[]): number {
  const xs: number[] = [];
  for (const r of rects) {
    xs.push(r.x, r.x + r.width);
  }
  xs.sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const xL = xs[i];
    const xR = xs[i + 1];
    if (xR <= xL) continue;
    const yIntervals: [number, number][] = [];
    for (const r of rects) {
      // include any rectangle that overlaps this x-slice
      if (r.x < xR && r.x + r.width > xL) {
        yIntervals.push([r.y, r.y + r.height]);
      }
    }
    if (yIntervals.length === 0) continue;
    yIntervals.sort((a, b) => a[0] - b[0]);
    let coveredY = 0;
    let curStart = yIntervals[0][0];
    let curEnd = yIntervals[0][1];
    for (let k = 1; k < yIntervals.length; k++) {
      const [s, e] = yIntervals[k];
      if (s <= curEnd) {
        if (e > curEnd) curEnd = e;
      } else {
        coveredY += curEnd - curStart;
        curStart = s;
        curEnd = e;
      }
    }
    coveredY += curEnd - curStart;
    area += coveredY * (xR - xL);
  }
  return area;
}
