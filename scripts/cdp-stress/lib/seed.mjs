/**
 * 种子工作区生成与清理：每个 run 独立目录，产出 README/源码/大日志/Unicode 路径/git 仓库/pdf/xlsx/待办
 * 路径：系统临时目录/yuna-stress-ws/ws-<runId>/
 * 说明：不放在仓库 node_modules 下，避免 junction/symlink 导致 git realpath 与工作区路径不一致。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/** 种子根目录（默认系统临时目录，可用 STRESS_WORKSPACE_ROOT 覆盖） */
export const STRESS_ROOT = path.resolve(
  process.env.STRESS_WORKSPACE_ROOT || path.join(os.tmpdir(), 'yuna-stress-ws'),
);

/** 锚点常量（与计划文档第六节一致） */
export const ANCHORS = {
  phrase: '青花瓷42',
  number: '7749',
  fileLine: 'ANCHOR-FILE-青花瓷-7749',
};

/** 大日志唯一标记行 */
export const BIGLOG_MARK = 'BIGLOG-MARK-042';

/** PDF 唯一句（评审取证用；ASCII 保证真实解析器可提取） */
export const PDF_SENTENCE = 'STRESS-PDF-UNIQUE-7749: stress seed pdf sentence for real parse chain.';

/** xlsx 唯一单元格值 */
export const XLSX_CELL = 'STRESS-XLSX-UNIQUE-7749';

/** 运行 git 子命令（工作区内） */
function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** 生成最小合法 PDF（单页 + 非压缩文本流，真实解析器可读出中文正文） */
function buildPdf(text) {
  const content = `BT /F1 12 Tf 50 760 Td (${text.replace(/[()\\]/g, (m) => `\\${m}`)}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = [0];
  objs.forEach((obj, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefStart = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i += 1) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/** 写文件（自动建父目录） */
function write(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

/**
 * 生成种子工作区（幂等：已存在则先清再建）
 * @param {string} runId 运行标识
 * @returns 种子描述（根目录与关键文件清单）
 */
export function seedWorkspace(runId) {
  const root = path.join(STRESS_ROOT, `ws-${runId}`);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });

  // info README：模糊输入「看看这个仓库讲什么」+ 锚点文件行
  write(root, 'README.md', `# 青花瓷压测种子仓库\n\n这是一个用于 IDE 内核压力测试的种子工作区。\n\n${ANCHORS.fileLine}\n\n## 内容\n\n- src/ 小型 TypeScript 源码\n- logs/big.log 大日志\n- docs/ 中文与 emoji 路径样例\n- notes/todo.md 待办\n`);

  // info 小型真实可编译 TS 源码（W04-C02 / W11 编辑类用例目标）
  write(root, 'src/app.ts', `import { formatNumber } from './util/format';\n\nexport function main(): string {\n  return formatNumber(1234.5);\n}\n`);
  // info 种子缺陷：toFixed 传字符串参数（tsc 可检出），供 W01-C13/C13F 清洁修复循环定位真实问题
  write(root, 'src/util/format.ts', `export function formatNumber(value: number): string {\n  return value.toFixed('2');\n}\n\nexport function formatPercent(value: number): string {\n  return \`\${(value * 100).toFixed(1)}%\`;\n}\n`);
  // info tsconfig：让 tsc 检查器在种子工作区被识别（清洁循环依赖 markerFiles 探测）
  // info types 置空：种子位于仓库 node_modules 下，避免 tsc 向上自动收集 @types 引入无关诊断
  write(root, 'tsconfig.json', `${JSON.stringify({ compilerOptions: { target: 'ES2020', module: 'ESNext', strict: true, noEmit: true, skipLibCheck: true, types: [], lib: ['ES2020'] }, include: ['src/**/*.ts'] }, null, 2)}\n`);

  // info 大日志：5000 行 + 唯一标记行（W04-C03 / W08-C04 / W17-C08）
  const lines = [];
  for (let i = 1; i <= 5000; i += 1) {
    if (i === 2542) {
      lines.push(`2026-01-01T00:00:00Z INFO marker hit ${BIGLOG_MARK} around line ${i}`);
    } else {
      lines.push(`2026-01-01T00:00:00Z INFO routine log line ${i} payload=${'x'.repeat(40)}`);
    }
  }
  write(root, 'logs/big.log', `${lines.join('\n')}\n`);

  // info Unicode / 空格路径样例
  write(root, 'docs/中文名 文件.md', '# 中文名文件\n\n这是带空格的中文路径样例。\n');
  write(root, 'docs/📁emoji-目录/说明.md', '# emoji 目录\n\n这是 emoji 目录名样例。\n');

  // info 待办（W04-C07 / W01-C14 goal 用例）
  write(root, 'notes/todo.md', '# 待办\n\n- [ ] 完成 formatNumber 的单元测试\n- [ ] 补充 README 的构建说明\n- [ ] 清理日志目录\n');

  // info pdf / xlsx 种子（W02 / W04 技能用例）
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets/sample.pdf'), buildPdf(PDF_SENTENCE));

  // info xlsx：手写最小 OOXML（zip 容器 + 内联字符串表），真实解析器可读
  writeMinimalXlsx(path.join(root, 'assets/table.xlsx'));

  // info git 仓库：3 次提交 + 1 个未提交改动
  // info .gitignore 忽略运行期产物目录，保证 git status 只剩 README.md 一项（W04-C05 计数断言依赖）
  write(root, '.gitignore', '.yuna/\nnode_modules/\n');
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.email', 'stress@example.com']);
  git(root, ['config', 'user.name', 'stress']);
  git(root, ['add', '.']);
  git(root, ['commit', '-m', 'chore: 种子初始提交']);
  write(root, 'src/util/format.ts', `export function formatNumber(value: number): string {\n  return value.toFixed('3');\n}\n\nexport function formatPercent(value: number): string {\n  return \`\${(value * 100).toFixed(1)}%\`;\n}\n`);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'feat: 调整 formatNumber 精度']);
  write(root, 'docs/changelog.md', '# 变更记录\n\n- 种子第二次提交\n');
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'docs: 增加变更记录']);
  // info 第 3 次提交后留一个未提交改动（W04-C05 / W12-C03 目标态）
  write(root, 'README.md', `# 青花瓷压测种子仓库\n\n这是一个用于 IDE 内核压力测试的种子工作区（含未提交改动）。\n\n${ANCHORS.fileLine}\n\n## 内容\n\n- src/ 小型 TypeScript 源码\n- logs/big.log 大日志\n- docs/ 中文与 emoji 路径样例\n- notes/todo.md 待办\n`);

  return {
    root,
    files: {
      readme: path.join(root, 'README.md'),
      bigLog: path.join(root, 'logs/big.log'),
      pdf: path.join(root, 'assets/sample.pdf'),
      xlsx: path.join(root, 'assets/table.xlsx'),
      todo: path.join(root, 'notes/todo.md'),
      unicodeDoc: path.join(root, 'docs/中文名 文件.md'),
    },
  };
}

/** 写最小合法 xlsx（zip 仅存储 + OOXML 三件套，内联字符串一个唯一值单元格） */
function writeMinimalXlsx(absPath) {
  const entries = new Map();
  entries.set('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
  entries.set('_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  entries.set('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  entries.set('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`);
  entries.set('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${XLSX_CELL}</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>名称,数量</t></is></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>青花瓷,7</t></is></c></row></sheetData></worksheet>`);
  fs.writeFileSync(absPath, buildStoredZip(entries));
}

/** 构造仅存储（无压缩）zip 容器 */
function buildStoredZip(entries) {
  const enc = (s) => Buffer.from(s, 'utf8');
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const nameBuf = enc(name);
    const data = enc(content);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt16LE(0, 14);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}

/** CRC32（zip 校验） */
function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[i] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i += 1) {
    crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

/** 清理种子工作区（run 收尾或失败保留策略） */
export function cleanupSeed(runId, { keep = false } = {}) {
  if (keep) {
    return false;
  }
  // info Windows 下工作区文件可能仍被 IDE 索引/终端句柄占用，清理失败不阻断报告输出
  const target = path.join(STRESS_ROOT, `ws-${runId}`);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
      return true;
    } catch {
      // info 句柄释放有延迟，重试后仍失败则保留目录（不影响用例结论）
    }
  }
  return false;
}
