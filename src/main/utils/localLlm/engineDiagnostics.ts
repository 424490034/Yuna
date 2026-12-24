/**
 * 引擎启动故障智能诊断：根据稳定故障码与底层报错特征给出可执行的排查步骤。
 */

// 诊断结论
export interface EngineDiagnosis {
  // 诊断类别标识
  kind:
    | 'model_not_found'
    | 'windows_policy_block'
    | 'out_of_memory'
    | 'port_conflict'
    | 'start_timeout'
    | 'missing_runtime_dll'
    | 'model_corrupted'
    | 'generic';
  // 简短标题
  title: string;
  // 具体处理步骤（按优先级排序）
  steps: string[];
}

// 从故障 detail 提取可匹配的文本（截断防止超大日志）
export function extractFaultText(fault: { code?: string; detail?: unknown } | null | undefined): string {
  if (!fault) {
    return '';
  }
  const parts: string[] = [];
  if (typeof fault.code === 'string') {
    parts.push(fault.code);
  }
  if (fault.detail && typeof fault.detail === 'object') {
    try {
      parts.push(JSON.stringify(fault.detail).slice(0, 4000));
    } catch {
      // 忽略循环引用
    }
  }
  return parts.join(' ');
}

// 诊断入口
export function diagnoseEngineFailure(fault: { code?: string; detail?: unknown } | null | undefined): EngineDiagnosis {
  const text = extractFaultText(fault).toLowerCase();
  const code = (fault?.code ?? '').toLowerCase();

  // 0. 模型不在模型库（提前判断，避免落入通用分支）
  if (code === 'model_not_found' || text.includes('model_not_found')) {
    return {
      kind: 'model_not_found',
      title: '请求的模型不在当前模型库中',
      steps: [
        '确认模型文件仍在模型目录中且未被移动或重命名；如刚导入或下载了新模型，点击「重新扫描模型」。',
        '核对请求的模型 ID（区分大小写与量化后缀，例如 :q4_k_m）。',
        '若该模型已被删除，可到「找模型」重新下载对应版本。',
      ],
    };
  }

  // 1. Windows 应用控制 / Smart App Control 拦截（os error 4551 等）
  if (
    text.includes('4551') ||
    text.includes('smart app control') ||
    text.includes('smartappcontrol') ||
    text.includes('应用程序控制策略') ||
    text.includes('app control policy') ||
    text.includes('device guard') ||
    text.includes('wsl/isolation') ||
    code.includes('policy_block')
  ) {
    return {
      kind: 'windows_policy_block',
      title: '引擎被 Windows 安全策略拦截（如 Smart App Control）',
      steps: [
        '在 Windows 安全中心 › 应用和浏览器控制 查看「Smart App Control（智能应用控制）」状态；若处于开启状态，新下载未签名二进制会被直接拦截。',
        '确认模型模块与 llama.cpp 构建来自可信来源后，可将引擎目录加入 Windows Defender 排除项（病毒和威胁防护 › 排除项）。',
        '在「llama.cpp 构建目录」中改选本机已验证可运行的构建版本，或先用 CPU 后端验证是否为二进制拦截问题。',
        '处理后点击「重新加载模型」重试。',
      ],
    };
  }

  // 2. 显存 / 内存不足
  if (
    text.includes('out of memory') ||
    text.includes('cuda error') && text.includes('memory') ||
    code.includes('insufficient_memory') ||
    text.includes('not enough memory') ||
    text.includes('显存不足')
  ) {
    return {
      kind: 'out_of_memory',
      title: '显存（或内存）不足，模型放不下当前参数',
      steps: [
        '使用加载参数里的「自动查找 GPU 层数」或 GPU 层数扫描，找出当前显存能放下的最大层数。',
        '把上下文长度调小（例如从 32K 降到 4K/8K），KV 缓存类型改为 q8_0 以节省显存。',
        '关闭其他占用显卡的程序（游戏、浏览器硬件加速、其它本地模型实例）后重试。',
        '仍不够时换用更低比特量化的模型版本（如 Q4_K_S / IQ3 系列）。',
      ],
    };
  }

  // 3. 端口冲突
  if (text.includes('address already in use') || text.includes('eaddrinuse') || text.includes('端口被占用')) {
    return {
      kind: 'port_conflict',
      title: '推理服务端口被其它进程占用',
      steps: [
        '查看运行日志确认冲突端口号，检查是否有残留的引擎进程或其它本地推理服务正在监听。',
        '关闭占用端口的其它实例后重新加载模型。',
      ],
    };
  }

  // 4. 启动超时 / 握手失败
  if (code.includes('timeout') || text.includes('timed out') || text.includes('handshake')) {
    return {
      kind: 'start_timeout',
      title: '引擎启动握手超时',
      steps: [
        '模型文件较大或硬盘读取较慢时首载耗时较长，可先将上下文调小再重试。',
        '检查杀毒软件是否在对大模型文件做实时扫描（必要时加入信任目录）。',
        '打开「查看运行日志」查看引擎 stderr 最后几行，确认具体卡点。',
      ],
    };
  }

  // 5. 缺少 CUDA / 运行时 DLL
  if (
    text.includes('dll') ||
    text.includes('0xc000007b') ||
    text.includes('cudart') ||
    text.includes('cannot open shared object') ||
    text.includes('shared library') ||
    code.includes('module_file_missing')
  ) {
    return {
      kind: 'missing_runtime_dll',
      title: '引擎缺少运行时依赖（如 CUDA DLL）',
      steps: [
        '确认所选 llama.cpp 构建的 CUDA 版本与本机驱动匹配；CUDA 运行库文件需与主程序在同一目录。',
        '可在「llama.cpp 构建目录」重新指向完整的官方发行包目录（解压后的完整目录，而不是单独一个 exe）。',
        '没有对应 CUDA 依赖时可临时切换到 CPU 后端加载模型验证。',
      ],
    };
  }

  // 6. 模型文件损坏或格式不符
  if (
    text.includes('magic') ||
    text.includes('gguf') && (text.includes('invalid') || text.includes('corrupt') || text.includes('mismatch')) ||
    text.includes('checksum') ||
    code.includes('model_file_invalid') ||
    code.includes('model_unsupported') ||
    text.includes('not a valid')
  ) {
    return {
      kind: 'model_corrupted',
      title: '模型文件损坏、未下载完整或格式不兼容',
      steps: [
        '在模型库检查该模型主权重文件大小是否与官方一致，不完整时请重新下载。',
        '确认下载的是主模型权重 GGUF（而不是 mmproj 投影器或草稿分片）。',
        '删除损坏文件后通过「找模型」重新下载完整版本。',
      ],
    };
  }

  // 通用兜底
  return {
    kind: 'generic',
    title: '引擎未能成功启动',
    steps: [
      '打开「查看运行日志」查看引擎输出的最后一行具体报错。',
      '尝试减少 GPU 分层数或缩小上下文长度后重新加载，排除显存问题。',
      '在「llama.cpp 构建目录」确认当前引擎目录有效，必要时重扫模型库。',
    ],
  };
}
