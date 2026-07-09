import { execFile } from 'node:child_process';

const regKeyPath =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\MyComputer\\NameSpace\\{3003502f-78af-46fc-b73f-481ab7ae1179}';

function execReg(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('reg.exe', args, { windowsHide: true }, (error, stdout) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(stdout);
    });
  });
}

function parseRegDwordValue(output: string): string | null {
  const match = output.match(
    /HiddenByDefault\s+REG_DWORD\s+([0-9a-fA-Fx]+)/,
  );
  if (!match?.[1]) return null;
  return match[1].toLowerCase();
}

export async function getHiddenByDefault(): Promise<string> {
  try {
    const out = await execReg(['query', regKeyPath, '/v', 'HiddenByDefault']);
    const value = parseRegDwordValue(out);
    return value ?? '-1';
  } catch {
    return '-1';
  }
}

export function showMyComputer(): void {
  void execReg([
    'add',
    regKeyPath,
    '/v',
    'HiddenByDefault',
    '/t',
    'REG_DWORD',
    '/d',
    '0',
    '/f',
  ]);
}

export function hiddenMyComputer(): void {
  void execReg([
    'add',
    regKeyPath,
    '/v',
    'HiddenByDefault',
    '/t',
    'REG_DWORD',
    '/d',
    '1',
    '/f',
  ]);
}
