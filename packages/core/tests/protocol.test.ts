import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildRazerReport,
  NOSTORE,
  POLL_RATE_1_ENCODE,
  POLL_RATE_2_ENCODE,
  VARSTORE,
} from '../src/protocol.ts';
import {
  fallbackDefinition,
  getFeatureSafety,
  isLiveVerifiedDevice,
  RAZER_VID,
} from '../src/devices.ts';

interface ProtocolVector {
  name: string;
  kind: 'raw' | 'set_dpi' | 'set_polling_v1' | 'set_polling_v2';
  txId: number;
  store?: 'nostore' | 'varstore';
  x?: number;
  y?: number;
  hz?: number;
  cmdClass: number;
  cmdId: number;
  dataSize: number;
  args: number[];
  expectedReportHex: string;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const vectorsPath = path.resolve(__dirname, '../data/protocol-vectors.json');
const payload = JSON.parse(fs.readFileSync(vectorsPath, 'utf8')) as {
  version: number;
  vectors: ProtocolVector[];
};

function toHexLower(buf: Uint8Array): string {
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

test('shared protocol-vectors.json matches TypeScript encoders byte-for-byte', () => {
  assert.ok(payload.vectors.length >= 10, 'Expected at least 10 protocol test vectors');

  for (const v of payload.vectors) {
    let report: Uint8Array;
    if (v.kind === 'set_dpi') {
      const storeByte = v.store === 'varstore' ? VARSTORE : NOSTORE;
      const x = v.x!;
      const y = v.y!;
      report = buildRazerReport(v.txId, 0x04, 0x05, 0x07, [
        storeByte,
        (x >> 8) & 0xff,
        x & 0xff,
        (y >> 8) & 0xff,
        y & 0xff,
        0x00,
        0x00,
      ]);
    } else if (v.kind === 'set_polling_v1') {
      const code = POLL_RATE_1_ENCODE[v.hz!];
      assert.notEqual(code, undefined, `Missing V1 code for ${v.hz}Hz`);
      report = buildRazerReport(v.txId, 0x00, 0x05, 0x01, [code]);
    } else if (v.kind === 'set_polling_v2') {
      const storeByte = v.store === 'varstore' ? VARSTORE : NOSTORE;
      const code = POLL_RATE_2_ENCODE[v.hz!];
      assert.notEqual(code, undefined, `Missing V2 code for ${v.hz}Hz`);
      report = buildRazerReport(v.txId, 0x00, 0x40, 0x02, [storeByte, code]);
    } else {
      report = buildRazerReport(v.txId, v.cmdClass, v.cmdId, v.dataSize, v.args);
    }

    assert.equal(
      toHexLower(report),
      v.expectedReportHex,
      `Mismatch on protocol vector "${v.name}"`
    );
  }
});

test('device safety gates accessory/keyboard/headset and fallbackDefinition infers category from HID caps', () => {
  const unknownMouse = fallbackDefinition(RAZER_VID, 0x9991, 'Unknown Mouse', {
    usagePage: 0x01,
    usage: 0x02,
  });
  assert.equal(unknownMouse.category, 'mouse');
  assert.equal(getFeatureSafety(unknownMouse, 'dpi'), 'experimental');

  const unknownKeyboard = fallbackDefinition(RAZER_VID, 0x9992, 'Unknown KB', {
    usagePage: 0x01,
    usage: 0x06,
  });
  assert.equal(unknownKeyboard.category, 'keyboard');
  assert.equal(getFeatureSafety(unknownKeyboard, 'lighting'), 'experimental');

  const unknownAccessory = fallbackDefinition(RAZER_VID, 0x9993, 'Unknown Dock', {
    usagePage: 0xff00,
    usage: 0x01,
  });
  assert.equal(unknownAccessory.category, 'accessory');
  assert.equal(getFeatureSafety(unknownAccessory, 'lighting'), 'experimental');

  const unknownNoCaps = fallbackDefinition(RAZER_VID, 0x9994, 'Unknown No Caps');
  assert.equal(unknownNoCaps.category, 'accessory');

  const knownAccessory = {
    ...unknownAccessory,
    isKnown: true,
    featureSafety: undefined,
  };
  assert.equal(getFeatureSafety(knownAccessory, 'lighting'), 'experimental');

  assert.equal(isLiveVerifiedDevice(RAZER_VID, 0x00a5), true);
  assert.equal(isLiveVerifiedDevice(RAZER_VID, 0x00a6), true);
  assert.equal(isLiveVerifiedDevice(RAZER_VID, 0x00b7), false);
});
