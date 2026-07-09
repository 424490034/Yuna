import util from 'util';
import iconv from 'iconv-lite';
import { exec } from 'child_process';
import { ASSETS_FOLDER_PATH } from '../../config/config';

const execAsync = util.promisify(exec);

export default async (fullPath: string, codePage = 850) => {
  const vbScript = `${ASSETS_FOLDER_PATH}\\lnkParser.wsf`;
  const resultBuffer = await execAsync(
    `chcp ${codePage} | cscript.exe /NoLogo ${vbScript} "${fullPath}"`,
    {
      encoding: 'buffer',
    }
  );
  if ((resultBuffer as unknown as { err: string }).err)
    throw Error((resultBuffer as unknown as { err: string }).err);
  if (resultBuffer.stderr && resultBuffer.stderr.length)
    throw Error(iconv.decode(resultBuffer.stderr, `cp${codePage}`));

  const result = iconv.decode(resultBuffer.stdout, `cp${codePage}`);
  const lines = result.split('\r\n');
  const lnkCsv = lines[0].split(',');
  return {
    targetPath: lnkCsv[0],
    windowStyle: lnkCsv[1],
    hotKey: lnkCsv[2],
    iconLocation: lnkCsv[3],
    description: lnkCsv[4],
    workingDirectory: lnkCsv[5],
  };
};
