/**
 * 线性插值重采样（主线程侧，与 worklet 内算法同构）：
 * 输入源率 PCM，输出目标率 PCM。48k→16k 时约每 3 个源样本产出 1 个目标样本。
 *
 * ScriptProcessor 回退路径在源率≠目标率时使用。
 */

/** 重采样器状态（跨调用保持插值游标） */
export interface ResamplerState {
  /** 上一源样本（跨调用边界插值用） */
  prev: number;
  /** 输出游标在当前源样本区间 [prev, cur] 的相对位置，≤1 时产出样本 */
  pos: number;
}

/** 创建重采样器初始状态（首个源样本原样直出） */
export function createResamplerState(): ResamplerState {
  return { prev: 0, pos: 1 };
}

/** 线性插值重采样：source 为源率样本，返回目标率样本（新数组，长度 ≈ source.length / ratio） */
export function resampleLinear(source: Float32Array, state: ResamplerState, ratio: number): Float32Array {
  if (ratio === 1) {
    return source.slice();
  }
  const outCapacity = Math.ceil(source.length / ratio) + Math.ceil(ratio) + 2;
  const out = new Float32Array(outCapacity);
  let filled = 0;
  for (let i = 0; i < source.length; i += 1) {
    const cur = source[i];
    // info 游标落在当前区间内即产出插值样本，每产出一个游标前移 ratio 个源样本
    while (state.pos <= 1 && filled < outCapacity) {
      out[filled] = state.prev + (cur - state.prev) * state.pos;
      filled += 1;
      state.pos += ratio;
    }
    state.pos -= 1;
    state.prev = cur;
  }
  return out.subarray(0, filled).slice();
}
