import { execSync } from 'child_process';
import { orderNow } from '../../../../xlOrder';

function getVscodePath() {
  const files = execSync('where code', { encoding: 'utf-8' })
    .trim()
    .split('\n');

  // 筛选出后缀为 code.cmd，且路径不包含 resources 的 VS Code
  return files.find(
    (path) => path.indexOf('code.cmd') !== -1 && !path.includes('resources'),
  );
}

export function openVscodeOrder(projectLocalPath: string) {
  try {
    const vscodePath = getVscodePath();

    if (!vscodePath) {
      orderNow('code .', projectLocalPath);
      return;
    }

    const order = `start /B "" "${vscodePath}" .`;
    execSync(order, {
      stdio: 'ignore',
      cwd: projectLocalPath,
    });
  } catch {
    orderNow('code .', projectLocalPath);
  }
}
