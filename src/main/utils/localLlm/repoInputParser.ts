/**
 * 仓库输入解析：支持粘贴 HuggingFace / 镜像 / ModelScope 链接或 owner/repo 直达具体模型仓库。
 */

// 解析结果
export interface ParsedRepoTarget {
  source: 'huggingface' | 'modelscope';
  repoId: string;
}

// 校验仓库路径为合法 owner/repo（严格拒绝点目录与多余段）
export function isValidRepoId(repoId: string): boolean {
  const segs = repoId.split('/');
  return (
    segs.length === 2 &&
    segs.every((seg) => /^[A-Za-z0-9_.-]+$/.test(seg) && seg !== '.' && seg !== '..')
  );
}

// 从 URL 路径里提取 owner/repo 前缀（去掉 /tree/... /resolve/... /blob/... 等后缀）
function extractOwnerRepo(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length < 2) {
    return null;
  }
  // ModelScope 链接常带 /models/owner/repo
  const startIdx = parts[0] === 'models' ? 1 : 0;
  const owner = parts[startIdx];
  const name = parts[startIdx + 1];
  if (!owner || !name) {
    return null;
  }
  return `${owner}/${name}`;
}

// 解析用户输入；返回 null 表示只是一般关键词而非直达仓库
export function parseRepoTargetInput(raw: string): ParsedRepoTarget | null {
  const text = raw.trim();
  if (!text) {
    return null;
  }

  // modelscope:owner/repo 显式前缀
  if (/^modelscope:/i.test(text)) {
    const rest = text.replace(/^modelscope:/i, '');
    return isValidRepoId(rest) ? { source: 'modelscope', repoId: rest } : null;
  }

  // URL 形式
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const host = url.hostname.toLowerCase();
      const repo = extractOwnerRepo(url.pathname);
      if (!repo || !isValidRepoId(repo)) {
        return null;
      }
      if (host === 'modelscope.cn' || host.endsWith('.modelscope.cn')) {
        return { source: 'modelscope', repoId: repo };
      }
      if (host === 'huggingface.co' || host === 'hf-mirror.com' || host === 'www.huggingface.co') {
        // 排除 huggingface 非模型路径（如 /api/models、/datasets/...）
        if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/datasets/') || url.pathname.startsWith('/spaces/')) {
          return null;
        }
        return { source: 'huggingface', repoId: repo };
      }
      return null;
    } catch {
      return null;
    }
  }

  // 裸 owner/repo（不含空格，恰好两段）
  if (!text.includes(' ') && isValidRepoId(text)) {
    return { source: 'huggingface', repoId: text };
  }
  return null;
}
