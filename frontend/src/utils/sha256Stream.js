/**
 * Incremental FIPS 180-4 SHA-256 implementation for constant-memory streaming verification
 * of large movie files without buffering the entire file into RAM.
 */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x, n) => (x >>> n) | (x << (32 - n));

export const createStreamingSha256 = () => {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const block = new Uint8Array(64);
  const w = new Uint32Array(64);
  let blockLen = 0;
  let totalBytes = 0;

  const processBlock = (b) => {
    for (let i = 0; i < 16; i += 1) {
      const off = i * 4;
      w[i] = ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b0, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b0) ^ (a & c) ^ (b0 & c);
      const temp2 = (S0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b0;
      b0 = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b0) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  };

  const update = (chunk) => {
    const data = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    let offset = 0;
    totalBytes += data.length;

    while (offset < data.length) {
      const take = Math.min(64 - blockLen, data.length - offset);
      block.set(data.subarray(offset, offset + take), blockLen);
      blockLen += take;
      offset += take;
      if (blockLen === 64) {
        processBlock(block);
        blockLen = 0;
      }
    }
  };

  const digestHex = () => {
    const bitLenHi = Math.floor((totalBytes * 8) / 0x100000000);
    const bitLenLo = (totalBytes * 8) >>> 0;

    update(new Uint8Array([0x80]));
    if (blockLen > 56) {
      update(new Uint8Array(64 - blockLen));
    }
    if (blockLen < 56) {
      update(new Uint8Array(56 - blockLen));
    }

    const lenBytes = new Uint8Array(8);
    const view = new DataView(lenBytes.buffer);
    view.setUint32(0, bitLenHi, false);
    view.setUint32(4, bitLenLo, false);
    block.set(lenBytes, 56);
    processBlock(block);
    blockLen = 0;

    return Array.from(h, (v) => v.toString(16).padStart(8, '0')).join('');
  };

  return { update, digestHex };
};

/**
 * Computes SHA-256 of a Blob/File using 2MB streaming slices to keep memory constant.
 */
export const computeBlobSha256 = async (blob, onSliceProgress) => {
  const hasher = createStreamingSha256();
  const sliceSize = 2 * 1024 * 1024;
  let offset = 0;

  while (offset < blob.size) {
    const end = Math.min(offset + sliceSize, blob.size);
    const buf = await blob.slice(offset, end).arrayBuffer();
    hasher.update(new Uint8Array(buf));
    offset = end;
    if (onSliceProgress) onSliceProgress(offset / blob.size);
  }
  return hasher.digestHex();
};
