#!/usr/bin/env node
// Simple Bluetooth native addon test runner (Node-only)
// Usage examples:
//   node scripts/native-tests/bluetooth.js scan
//   node scripts/native-tests/bluetooth.js scan-stream
//   node scripts/native-tests/bluetooth.js info --id <deviceId>
//   node scripts/native-tests/bluetooth.js connect --id <deviceId>
//   node scripts/native-tests/bluetooth.js disconnect --id <deviceId>
//   node scripts/native-tests/bluetooth.js connected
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

function usage() {
  console.log('Usage: node scripts/native-tests/bluetooth.js <command> [options]');
  console.log('Commands:');
  console.log('  scan');
  console.log('  scan-stream');
  console.log('  watch [--ms <duration>]');
  console.log('  info --id <deviceId>');
  console.log('  connect --id <deviceId>');
  console.log('  disconnect --id <deviceId>');
  console.log('  connected');
}

async function main() {
  if (os.platform() !== 'win32') {
    console.error('This test script currently supports Windows only.');
    process.exit(1);
  }
  const native = loadNative();
  assertFn(native, 'bluetoothScan');
  assertFn(native, 'bluetoothScanStream');
  assertFn(native, 'bluetoothConnect');
  assertFn(native, 'bluetoothDisconnect');
  assertFn(native, 'bluetoothDeviceInfo');
  assertFn(native, 'bluetoothConnected');
  assertFn(native, 'bluetoothWatcherStart');
  assertFn(native, 'bluetoothWatcherStop');
  const { bluetoothScan, bluetoothScanStream, bluetoothConnect, bluetoothDisconnect, bluetoothDeviceInfo, bluetoothConnected } = native;
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || !['scan', 'scan-stream', 'watch', 'info', 'connect', 'disconnect', 'connected'].includes(cmd)) {
    usage();
    process.exit(1);
  }

  try {
    switch (cmd) {
      case 'scan': {
        const res = bluetoothScan();
        console.log(JSON.stringify(res, null, 2));
        break;
      }
      case 'scan-stream': {
        const count = bluetoothScanStream((d) => {
          console.log(JSON.stringify(d, null, 2));
        });
        console.log(`count=${count}`);
        break;
      }
      case 'watch': {
        const durRaw = getArg(args, 'ms');
        const dur = durRaw ? parseInt(durRaw, 10) : 15000;
        const durationMs = Number.isFinite(dur) && dur > 0 ? dur : 15000;
        const id = native.bluetoothWatcherStart((evt) => {
          // evt: { type: 'added'|'updated'|'removed', device: {...} }
          console.log(JSON.stringify(evt, null, 2));
        });
        if (!id || typeof id !== 'number') {
          console.error('Failed to start watcher.');
          process.exit(1);
        }
        console.log(`watcher started id=${id}, durationMs=${durationMs}`);
        await new Promise((resolve) => {
          setTimeout(() => {
            const stopped = native.bluetoothWatcherStop(id);
            console.log(`watcher stopped id=${id} ok=${stopped === true}`);
            resolve();
          }, durationMs);
        });
        break;
      }
      case 'info': {
        const id = getArg(args, 'id') || '';
        if (!id) {
          console.error('Missing --id');
          usage();
          process.exit(1);
        }
        const res = bluetoothDeviceInfo(id);
        console.log(JSON.stringify(res, null, 2));
        break;
      }
      case 'connect': {
        const id = getArg(args, 'id') || '';
        if (!id) {
          console.error('Missing --id');
          usage();
          process.exit(1);
        }
        const res = bluetoothConnect(id);
        console.log(JSON.stringify(res, null, 2));
        break;
      }
      case 'disconnect': {
        const id = getArg(args, 'id') || '';
        if (!id) {
          console.error('Missing --id');
          usage();
          process.exit(1);
        }
        const res = bluetoothDisconnect(id);
        console.log(JSON.stringify(res, null, 2));
        break;
      }
      case 'connected': {
        const res = bluetoothConnected();
        console.log(JSON.stringify(res, null, 2));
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
