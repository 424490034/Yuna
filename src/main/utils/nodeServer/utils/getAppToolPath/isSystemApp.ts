/**
 * 判断是否为系统应用（Windows）
 */
export function isSystemApp(displayName: string): boolean {
  const systemKeywords = [
    'Microsoft Visual C\\+\\+',
    'Microsoft \\.NET',
    '^Windows',
    'DirectX',
    'KB\\d+',
    'Security Update',
    'Hotfix',
    'Microsoft Office',
    'Windows SDK',
    'Visual C\\+\\+ Redistributable',
  ];

  return systemKeywords.some((keyword) =>
    new RegExp(keyword, 'i').test(displayName),
  );
}
