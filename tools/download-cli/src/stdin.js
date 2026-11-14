import readline from 'node:readline';

// 从 stdin 读取第一行非空 token
export async function readTokenFromStdin(input = process.stdin) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      const token = line.trim();
      if (token) {
        return token;
      }
    }
    return '';
  } finally {
    rl.close();
  }
}
