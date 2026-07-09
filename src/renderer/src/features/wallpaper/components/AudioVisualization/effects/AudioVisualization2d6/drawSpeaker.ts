export type DrawSpeakerParams = {
  ctx: CanvasRenderingContext2D;
  cx: number;
  cy: number;
  radius: number;
  dpr: number;
  energy01: number;
  bass01: number;
  mid01: number;
  treble01: number;
  time: number;
  side: 'left' | 'right';
  tiltDeg?: number;
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const addCircle = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
) => {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
};

const fillRadial = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  stops: Array<{ p: number; c: string }>,
) => {
  const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
  for (const s of stops) g.addColorStop(s.p, s.c);
  ctx.fillStyle = g;
  ctx.fill();
};

const strokeRadial = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  stops: Array<{ p: number; c: string }>,
) => {
  const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
  for (const s of stops) g.addColorStop(s.p, s.c);
  ctx.strokeStyle = g;
  ctx.stroke();
};

const drawScrew = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  angle: number,
) => {
  const x = cx + Math.cos(angle) * r;
  const y = cy + Math.sin(angle) * r;
  const rr = Math.max(1, r * 0.055);
  addCircle(ctx, x, y, rr);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fill();
  ctx.lineWidth = Math.max(0.75, rr * 0.22);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.stroke();
};

export const applySpeakerTransform = (
  ctx: CanvasRenderingContext2D,
  side: DrawSpeakerParams['side'],
  tiltDeg: number,
) => {
  const tilt = (side === 'left' ? 1 : -1) * (tiltDeg * (Math.PI / 180));
  ctx.rotate(tilt);
  const shearX = side === 'left' ? 0.12 : -0.12;
  ctx.transform(1, 0, shearX, 0.92, 0, 0);
};

export const drawSpeaker = ({
  ctx,
  cx,
  cy,
  radius,
  dpr,
  energy01: energy,
  bass01,
  mid01,
  treble01,
  time,
  side,
  tiltDeg,
}: DrawSpeakerParams) => {
  const base = clamp01(energy);
  const bassLift = Math.pow(clamp01(bass01), 0.55);
  const midLift = Math.pow(clamp01(mid01), 0.85);
  const shimmer = clamp01(base * 0.45 + treble01 * 0.8);
  const phase = side === 'left' ? 0 : 1.35;
  const osc01 = 0.5 + 0.5 * Math.sin(time * 0.18 + phase);
  const playDrive = clamp01(base * 1.25 + bassLift * 0.95 + midLift * 0.35);
  const pulse = clamp01(playDrive * (0.28 + 0.5 * osc01));
  const thump = clamp01(bassLift * 0.65 + pulse * 0.95);
  const wobble = Math.sin(time * 0.11 + phase) * thump;

  const outerR = radius;
  const plateR = outerR * 0.95;
  const rimR = outerR * 0.83;
  const surroundR = outerR * 0.72;
  const coneR = outerR * lerp(0.46, 0.66, thump);
  const capR = coneR * lerp(0.2, 0.38, clamp01(0.35 + 0.65 * thump));

  ctx.save();
  ctx.translate(cx, cy);
  applySpeakerTransform(ctx, side, tiltDeg ?? 45);
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 22 * dpr;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10 * dpr;

  addCircle(ctx, 0, 0, plateR);
  fillRadial(ctx, -plateR * 0.1, -plateR * 0.12, plateR * 0.05, plateR, [
    { p: 0, c: 'rgba(255,255,255,0.14)' },
    { p: 0.25, c: 'rgba(120,120,120,0.18)' },
    { p: 0.7, c: 'rgba(40,40,40,0.92)' },
    { p: 1, c: 'rgba(10,10,10,0.98)' },
  ]);

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  addCircle(ctx, 0, 0, plateR);
  ctx.lineWidth = 2 * dpr;
  strokeRadial(ctx, 0, 0, plateR * 0.2, plateR, [
    { p: 0, c: 'rgba(255,255,255,0.22)' },
    { p: 0.55, c: 'rgba(0,0,0,0.35)' },
    { p: 1, c: 'rgba(255,255,255,0.08)' },
  ]);

  for (let i = 0; i < 6; i++) {
    drawScrew(ctx, 0, 0, plateR * 0.86, (i / 6) * Math.PI * 2);
  }

  addCircle(ctx, 0, 0, rimR);
  fillRadial(ctx, -rimR * 0.08, -rimR * 0.12, rimR * 0.1, rimR, [
    { p: 0, c: 'rgba(220,220,220,0.12)' },
    { p: 0.35, c: 'rgba(40,40,40,0.7)' },
    { p: 1, c: 'rgba(0,0,0,0.88)' },
  ]);

  addCircle(ctx, 0, 0, surroundR);
  const surroundPulse = lerp(
    0.06,
    0.22,
    clamp01(thump * 0.95 + midLift * 0.45),
  );
  fillRadial(ctx, 0, 0, surroundR * 0.2, surroundR, [
    { p: 0, c: 'rgba(10,10,10,0.85)' },
    { p: 0.55, c: `rgba(60,60,60,${0.8 + surroundPulse})` },
    { p: 1, c: 'rgba(0,0,0,0.95)' },
  ]);

  const coneOffset = (side === 'left' ? -1 : 1) * wobble * 2.2 * dpr;
  addCircle(ctx, coneOffset, -coneOffset * 0.25, coneR);
  const coneLight = lerp(0.08, 0.28, clamp01(shimmer * 0.85 + thump * 0.6));
  fillRadial(ctx, -coneR * 0.22, -coneR * 0.18, coneR * 0.05, coneR, [
    { p: 0, c: `rgba(255,255,255,${coneLight})` },
    { p: 0.25, c: `rgba(180,180,180,${0.18 + coneLight * 0.35})` },
    { p: 0.7, c: 'rgba(70,70,70,0.85)' },
    { p: 1, c: 'rgba(25,25,25,0.95)' },
  ]);

  addCircle(ctx, coneOffset * 1.15, -coneOffset * 0.12, capR);
  const capPulse = lerp(
    0.08,
    0.26,
    clamp01(base * 0.85 + midLift * 0.35 + thump * 0.8),
  );
  fillRadial(ctx, -capR * 0.12, -capR * 0.12, capR * 0.05, capR, [
    { p: 0, c: `rgba(255,255,255,${0.18 + capPulse})` },
    { p: 0.3, c: 'rgba(170,170,170,0.25)' },
    { p: 1, c: 'rgba(10,10,10,0.95)' },
  ]);

  const ringR = outerR * 1.02;
  const ringAlpha = lerp(0.02, 0.14, clamp01(bass01 * 0.9 + base * 0.35));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineWidth = 2.5 * dpr;
  ctx.beginPath();
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = ringR;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = `rgba(140,220,255,${ringAlpha})`;
  ctx.stroke();
  ctx.restore();

  ctx.restore();
};
