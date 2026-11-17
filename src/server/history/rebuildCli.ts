import path from 'node:path';
import { loadServerConfig } from '../config';
import { createHistoryStore } from './historyStore';

/**
 * CLI 入口
 */
const main = async (): Promise<void> => {
  const dataDirIndex = process.argv.indexOf('--data-dir');
  if (dataDirIndex >= 0) {
    const value = process.argv[dataDirIndex + 1];
    if (!value) {
      throw new Error('--data-dir 需要目录参数');
    }
    process.env.YUNA_DATA_DIR = path.resolve(value);
  }
  const config = loadServerConfig();
  const store = createHistoryStore(config.historyFile, config.maxHistory);
  try {
    const status = await store.rebuildDatabase();
    process.stdout.write(`${JSON.stringify({ status }, null, 2)}\n`);
    if (status.degraded) {
      process.exitCode = 1;
    }
  } finally {
    store.close();
  }
};

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
