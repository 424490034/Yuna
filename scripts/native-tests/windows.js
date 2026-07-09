#!/usr/bin/env node
// Simple Windows enumeration native addon test runner (Node-only)
// Usage examples:
//   node scripts/native-tests/windows.js list [--includeHidden true|false] [--noFilter true|false]
//   node scripts/native-tests/windows.js find [--title <str>] [--className <str>] [--includeHidden true|false] [--noFilter true|false]
/* eslint-disable @typescript-eslint/no-require-imports */

const path = require('path');
const os = require('os');

function loadNative() {
  try {
    // Prefer bindings if available
    // eslint-disable-next-line global-require
    return require('bindings')('web-manage-pci');
  } catch (_) {
    const candidates = [
      path.resolve(__dirname, '../../build/Release/web-manage-pci.node'),
      path.resolve(__dirname, '../../src/build/Release/web-manage-pci.node'),
    ];
    for (const p of candidates) {
      try {
        // eslint-disable-next-line global-require
        return require(p);
      } catch (_) {
        // try next candidate
      }
    }
    console.error('Failed to load native addon web-manage-pci.');
    console.error('Ensure native addon is built for Node:');
    console.error('  1) npm run install:all');
    console.error('  2) npm run gyp-rebuild');
    process.exit(1);
  }
}

function assertFn(native, name) {
  if (!native || typeof native[name] !== 'function') {
    console.error(`Native function '${name}' not available.`);
    console.error('Rebuild native addon and retry:');
    console.error('  npm run install:all && npm run gyp-rebuild');
    process.exit(1);
  }
}

function getArg(args, name) {
  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function getBoolArg(args, name) {
  const val = getArg(args, name);
  if (val === undefined) return undefined;
  return val === 'true' || val === '1';
}

function usage() {
  console.log('Usage: node scripts/native-tests/windows.js <command> [options]');
  console.log('Commands:');
  console.log('  list [--includeHidden true|false] [--noFilter true|false]');
  console.log('  find [--title <str>] [--className <str>] [--includeHidden true|false] [--noFilter true|false]');
}

function bufferToHex(buf) {
  if (!Buffer.isBuffer(buf)) return '';
  return buf.toString('hex');
}

async function main() {
  if (os.platform() !== 'win32') {
    console.error('This test script currently supports Windows only.');
    process.exit(1);
  }
  const native = loadNative();
  assertFn(native, 'listWindows');
  assertFn(native, 'findWindow');
  const { listWindows, findWindow } = native;
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || !['list', 'find'].includes(cmd)) {
    usage();
    process.exit(1);
  }

  try {
    switch (cmd) {
      case 'list': {
        const includeHiddenArg = getBoolArg(args, 'includeHidden');
        const noFilterArg = getBoolArg(args, 'noFilter');
        const includeHidden = typeof includeHiddenArg === 'boolean' ? includeHiddenArg : false;
        const noFilter = typeof noFilterArg === 'boolean' ? noFilterArg : false;
        const res = listWindows({ includeHidden, noFilter }) || [];
        const out = Array.isArray(res)
          ? res.map((w) => ({
              index: (w && typeof w.index === 'number') ? w.index : 0,
              hWndHex: (w && typeof w.hWndHex === 'string') ? w.hWndHex : '',
              title: (w && typeof w.title === 'string') ? w.title : '',
              className: (w && typeof w.className === 'string') ? w.className : '',
              pid: (w && typeof w.pid === 'number') ? w.pid : 0,
            }))
          : [];
        console.log(JSON.stringify({ count: out.length, windows: out }, null, 2));
        break;
      }
      case 'find': {
        const title = getArg(args, 'title') || '';
        const className = getArg(args, 'className') || '';
        const includeHiddenArg = getBoolArg(args, 'includeHidden');
        const noFilterArg = getBoolArg(args, 'noFilter');
        const includeHidden = typeof includeHiddenArg === 'boolean' ? includeHiddenArg : false;
        const noFilter = typeof noFilterArg === 'boolean' ? noFilterArg : false;
        const buf = findWindow({ title, className, includeHidden, noFilter });
        if (!buf || !Buffer.isBuffer(buf)) {
          console.log(JSON.stringify({ found: false }, null, 2));
        } else {
          console.log(JSON.stringify({ found: true, handleHex: bufferToHex(buf), handleBase64: buf.toString('base64') }, null, 2));
        }
        break;
      }
      default: {
        usage();
        process.exit(1);
      }
    }
  } catch (err) {
    console.error('Error:', err && err.message ? err.message : String(err));
    process.exit(1);
  }
}

main();