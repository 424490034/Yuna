#!/usr/bin/env node
// Simple Speech native addon test runner (Node-only)
// Usage examples:
//   node scripts/native-tests/speech.js realtime
//   node scripts/native-tests/speech.js file --path <path_to_wav>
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
  console.log('Usage: node scripts/native-tests/speech.js <command> [options]');
  console.log('Commands:');
  console.log('  realtime');
  console.log('  file --path <path_to_wav>');
  console.log('  support');
}

async function main() {
  if (os.platform() !== 'win32') {
    console.error('This test script currently supports Windows only.');
    process.exit(1);
  }
  const native = loadNative();
  assertFn(native, 'startRealTimeRecognition');
  assertFn(native, 'stopRealTimeRecognition');
  assertFn(native, 'recognizeAudioFile');
  assertFn(native, 'getSpeechSupport');

  const { startRealTimeRecognition, stopRealTimeRecognition, recognizeAudioFile, getSpeechSupport } = native;
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || !['realtime', 'file', 'support'].includes(cmd)) {
    usage();
    process.exit(1);
  }

  try {
    switch (cmd) {
      case 'support': {
        console.log('Checking speech recognition support...');
        const support = getSpeechSupport();
        console.log('Support:', JSON.stringify(support, null, 2));
        break;
      }
      case 'realtime': {
        console.log('Starting real-time recognition... (Speak into your microphone)');
        console.log('Press Ctrl+C to stop.');
        
        const success = startRealTimeRecognition((text) => {
          console.log('Recognized:', text);
        });

        if (!success) {
            console.error('Failed to start real-time recognition.');
        } else {
            // Keep process alive for a bit to test
            setTimeout(() => {
                console.log('Stopping recognition after 10 seconds...');
                stopRealTimeRecognition();
            }, 10000);
        }
        break;
      }
      case 'file': {
        const filePath = getArg(args, 'path');
        if (!filePath) {
            console.error('Missing --path argument');
            usage();
            process.exit(1);
        }
        console.log(`Recognizing file: ${filePath}`);
        recognizeAudioFile(filePath, (err, text) => {
            if (err) {
                console.error('Error:', err);
            } else {
                console.log('Result:', text);
            }
        });
        break;
      }
      default:
        usage();
    }
  } catch (err) {
    console.error('Error executing command:', err);
  }
}

main();
