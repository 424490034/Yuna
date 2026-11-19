// info 语音讨论 NLMS 回声消除纯算法类（渲染层采音链与主进程共用，零依赖主进程模块）
// info 标准归一化最小均方（NLMS）：以扬声器参考信号自适应滤除麦克风中的回声分量

/** NLMS 自适应步长（权衡收敛速度与失调） */
const NLMS_MU = 0.5;

/** 归一化分母防零项（避免参考信号静默期除零） */
const NLMS_EPS = 1e-6;

/**
 * NLMS 回声消除器：以扬声器参考信号自适应滤除麦克风中的回声分量
 */
export class DiscussionEchoCanceller {
  /** tap 长度（自适应滤波器阶数） */
  private readonly taps: number;

  /** 参考信号延迟线（最近 taps 个参考样本，环形缓冲扁平化） */
  private x: Float32Array;

  /** 自适应权重（w·x 即回声估计） */
  private w: Float32Array;

  /** 双讲冻结标记（true 时权重不更新） */
  private frozen: boolean;

  /** 构造：tap 长度默认 256（对应 16k 采样下 16ms 回声路径） */
  constructor(tapLength = 256) {
    this.taps = Math.max(1, tapLength);
    this.x = new Float32Array(this.taps);
    this.w = new Float32Array(this.taps);
    this.frozen = false;
  }

  /**
   * 处理一帧麦克风信号（16k f32）；ref 为同时刻扬声器参考帧；返回消回声后的信号（新数组）
   */
  process(mic: Float32Array, ref: Float32Array): Float32Array {
    const out = new Float32Array(mic.length);
    for (let i = 0; i < mic.length; i += 1) {
      // info 参考延迟线右移：最新样本入 x[0]，其余后移
      for (let k = this.taps - 1; k > 0; k -= 1) {
        this.x[k] = this.x[k - 1]!;
      }
      this.x[0] = ref[i] ?? 0;
      // info 回声估计 y = w·x；误差 e = mic - y
      let y = 0;
      let xEnergy = 0;
      for (let k = 0; k < this.taps; k += 1) {
        y += this.w[k]! * this.x[k]!;
        xEnergy += this.x[k]! * this.x[k]!;
      }
      const e = mic[i]! - y;
      // info 未冻结时按 NLMS 更新权重（双讲保护：近端语音期间系数不被带偏）
      if (!this.frozen) {
        const step = (NLMS_MU * e) / (xEnergy + NLMS_EPS);
        for (let k = 0; k < this.taps; k += 1) {
          this.w[k] = this.w[k]! + step * this.x[k]!;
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
    this.frozen = false;
  }
}
