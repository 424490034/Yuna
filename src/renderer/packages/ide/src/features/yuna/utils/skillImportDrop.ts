import { createPlatformYunaShell } from '../../../../../agent-chat/src/shell/platformYunaShell';
type YunaShellWithGetPath = ReturnType<typeof createPlatformYunaShell> & {
  getPathForFile?: (file: File) => string | null;
};
const platformShell: YunaShellWithGetPath = createPlatformYunaShell() as YunaShellWithGetPath;

export function isZipPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return lower.endsWith('.zip');
}

export async function getPathFromFile(file: File): Promise<string | null> {
  try {
    // Electron: webUtils.getPathForFile or shell.getPathForFile
    const webUtils = (window as unknown as { electron?: { webUtils?: { getPathForFile?: (f: File) => string | null } } }).electron?.webUtils;
    if (webUtils?.getPathForFile) {
      return webUtils.getPathForFile(file) || null;
    }
    if (platformShell.getPathForFile) {
      return platformShell.getPathForFile(file) || null;
    }
    // fallback
    return (file as File & { path?: string }).path || null;
  } catch {
    return (file as File & { path?: string }).path || null;
  }
}

export async function extractSkillPackageDropPath(dataTransfer: DataTransfer): Promise<{
  path: string | null;
  isZip: boolean;
}> {
  if (!dataTransfer?.files || dataTransfer.files.length === 0) {
    return { path: null, isZip: false };
  }
  const file = dataTransfer.files[0];
  const filePath = await getPathFromFile(file);
  if (!filePath) {
    return { path: null, isZip: false };
  }
  // folder drops often have empty extension; zip has .zip
  if (isZipPath(filePath)) {
    return { path: filePath, isZip: true };
  }
  // treat as directory if it's a folder drop or no extension
  return { path: filePath, isZip: false };
}
