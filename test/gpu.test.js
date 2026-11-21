import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSoftwareRenderer } from '../lib/gpu.js';

test('소프트웨어 그리기 장치 이름을 가림', () => {
  for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'Mesa softpipe', 'Microsoft Basic Render Driver', 'Google SwiftShader']) assert.equal(isSoftwareRenderer(n), true, n);
  for (const n of ['ANGLE (Intel, Intel(R) UHD Graphics 770 (0x00004680) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Apple GPU', 'Adreno (TM) 740', 'NVIDIA GeForce RTX 3060', '', null, undefined]) assert.equal(isSoftwareRenderer(n), false, String(n));
});
