// info 语音讨论 NLMS 回声消除纯算法类（渲染层采音链与主进程共用，零依赖主进程模块）
// info 标准归一化最小均方（NLMS）：以扬声器参考信号自适应滤除麦克风中的回声分量

/** NLMS 默认步长（偏保守，接线场景可覆盖；过大易失调过小收敛慢） */
const NLMS_DEFAULT_MU = 0.5;

/** 语音讨论采音链接线用步长（低失调优先，外放回声残余压制） */
export const DISCUSSION_NLMS_MU = 0.2;

/** 归一化分母防零项（避免参考信号静默期除零） */
const NLMS_EPS = 1e-6;

/**
 * NLMS 回声消除器：以扬声器参考信号自适应滤除麦克风中的回声分量
 */
export class DiscussionEchoCanceller {
  /** tap 长度（自适应滤波器阶数） */
  private readonly taps: number;

  /** 自适应步长 */
  private readonly mu: number;

  /** 参考信号环形缓冲（最近 taps 个参考样本，head 指向最新样本位置） */
  private x: Float32Array;

  /** 环形缓冲写指针（0 ≤ head < taps，每样本右移一位） */
  private head: number;

  /** 自适应权重（w·x 即回声估计；w[k] 对应 k 样本前的参考样本） */
  private w: Float32Array;

  /** 双讲冻结标记（true 时权重不更新） */
  private frozen: boolean;

  /** 构造：tap 长度默认 256（对应 16k 采样下 16ms 回声路径）；μ 默认 0.5，采音链接线传 0.2 */
  constructor(tapLength = 256, mu = NLMS_DEFAULT_MU) {
    this.taps = Math.max(1, tapLength);
    this.mu = mu;
    this.x = new Float32Array(this.taps);
    this.head = 0;
    this.w = new Float32Array(this.taps);
    this.frozen = false;
  }

  /**
   * 处理一帧麦克风信号（16k f32）；ref 为同时刻扬声器参考帧；返回消回声后的信号（新数组）
   */
  process(mic: Float32Array, ref: Float32Array): Float32Array {
    const out = new Float32Array(mic.length);
    for (let i = 0; i < mic.length; i += 1) {
      // info 参考延迟线环形推进：head 前移一位写入最新样本（O(1)，无逐位搬移）
      this.head = (this.head + 1) % this.taps;
      this.x[this.head] = ref[i] ?? 0;
      // info 回声估计 y = w·x；误差 e = mic - y（x[(head-k+taps)%taps] 为 k 样本前的参考样本）
      let y = 0;
      let xEnergy = 0;
      for (let k = 0; k < this.taps; k += 1) {
        const xk = this.x[(this.head - k + this.taps) % this.taps]!;
        y += this.w[k]! * xk;
        xEnergy += xk * xk;
      }
      const e = mic[i]! - y;
      // info 未冻结时按 NLMS 更新权重（双讲保护：近端语音期间系数不被带偏）
      if (!this.frozen) {
        const step = (this.mu * e) / (xEnergy + NLMS_EPS);
        for (let k = 0; k < this.taps; k += 1) {
          const xk = this.x[(this.head - k + this.taps) % this.taps]!;
          this.w[k] = this.w[k]! + step * xk;
        }
      }
      out[i] = e;
    }
    return out;
  }

  /** 双讲冻结：暂停权重自适应（检测到近端语音时调用，防系数被近端信号带偏） */
  freeze(): void {
    this.frozen = true;
  }

  /** 解冻 */
  unfreeze(): void {
    this.frozen = false;
  }

  /** 重置状态（延迟线与权重清零、解除冻结） */
  reset(): void {
    this.x.fill(0);
    this.w.fill(0);
    this.head = 0;
    this.frozen = false;
  }
}
