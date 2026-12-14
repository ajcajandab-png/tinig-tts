// Tinig voice helper (Cloudflare Worker)
// Lets the Tinig website use Microsoft's Filipino voices (Angelo and Blessica),
// the same voices the open-source edge-tts project uses.
// The website sends text, this helper asks Microsoft for the audio and returns an MP3.

const ALLOWED_ORIGINS = ['https://ajcajandab-png.github.io'];
const VOICES = {
  'fil-PH-AngeloNeural': 'fil-PH-AngeloNeural',
  'fil-PH-BlessicaNeural': 'fil-PH-BlessicaNeural',
};
const MAX_CHARS = 1500;

const TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const CHROMIUM_FULL = '143.0.3650.75';
const CHROMIUM_MAJOR = CHROMIUM_FULL.split('.')[0];
const GEC_VERSION = '2-' + CHROMIUM_FULL;
const WSS_BASE = 'https://api.msedgeservices.com/tts/cognitiveservices/websocket/v1';

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method === 'GET') {
      return json({ ok: true, name: 'Tinig voice helper', version: 2, voices: Object.keys(VOICES) }, 200, cors);
    }
    if (request.method !== 'POST') return json({ error: 'Use POST' }, 405, cors);
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return json({ error: 'Not allowed from this site' }, 403, cors);

    let body;
    try { body = await request.json(); } catch (e) { return json({ error: 'Send JSON' }, 400, cors); }
    const text = String(body.text || '').trim();
    const voice = VOICES[body.voice] ? body.voice : 'fil-PH-BlessicaNeural';
    const speed = Math.min(2, Math.max(0.5, Number(body.rate) || 1));
    if (!text) return json({ error: 'No text' }, 400, cors);
    if (text.length > MAX_CHARS) return json({ error: `Text too long (max ${MAX_CHARS} characters per request)` }, 413, cors);

    try {
      const mp3 = await synthesize(text, VOICES[voice], speed);
      return new Response(mp3, { status: 200, headers: { ...cors, 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
    } catch (e) {
      const busy = /429/.test(String(e && e.message));
      return json({ error: busy ? 'Voice service is busy, try again in a few seconds' : 'Voice service error: ' + (e && e.message || e) }, busy ? 503 : 502, cors);
    }
  },
};

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

function escapeXml(s) {
  return s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
}

async function synthesize(text, voiceName, speed) {
  const gec = await secMsGec();
  const url = `${WSS_BASE}?Ocp-Apim-Subscription-Key=${TOKEN}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=${GEC_VERSION}`;
  const resp = await fetch(url, {
    headers: {
      'Upgrade': 'websocket',
      'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'Pragma': 'no-cache',
      'Cache-Control': 'no-cache',
      'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR}.0.0.0`,
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  const ws = resp.webSocket;
  if (!ws) throw new Error('Microsoft refused the connection (HTTP ' + resp.status + ')');
  ws.accept();

  const pct = Math.round((speed - 1) * 100);
  const rate = (pct >= 0 ? '+' : '') + pct + '%';
  const reqId = crypto.randomUUID().replace(/-/g, '');

  return await new Promise((resolve, reject) => {
    const parts = [];
    const seen = [];   // what Microsoft sent, to explain a failure
    let total = 0, finished = false, chain = Promise.resolve();
    const done = (err) => {
      if (finished) return; finished = true; clearTimeout(timer);
      try { ws.close(1000, 'done'); } catch (e) {}
      if (err) return reject(err);
      if (!total) return reject(new Error('No audio came back [' + seen.slice(0, 8).join(' | ') + ']'));
      const out = new Uint8Array(total); let o = 0;
      for (const p of parts) { out.set(p, o); o += p.length; }
      resolve(out);
    };
    const timer = setTimeout(() => done(new Error('Timed out waiting for audio')), 25000);
    const handle = async (data) => {
      if (finished) return;
      if (typeof data === 'string') {
        const path = (data.match(/Path:([^\r\n]*)/) || [])[1] || '?';
        seen.push(path === 'turn.end' || path === 'turn.start' || path === 'response' ? path : 'text ' + data.slice(0, 160).replace(/\s+/g, ' '));
        if (path === 'turn.end') done();
        return;
      }
      let buf;
      if (data instanceof ArrayBuffer) buf = new Uint8Array(data);
      else if (ArrayBuffer.isView(data)) buf = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      else if (data && typeof data.arrayBuffer === 'function') buf = new Uint8Array(await data.arrayBuffer());
      else { seen.push('unknown frame ' + typeof data); return; }
      if (buf.length < 2) { seen.push('short frame'); return; }
      const headerLen = (buf[0] << 8) | buf[1];
      if (headerLen + 2 > buf.length) { seen.push('bad frame'); return; }
      const header = new TextDecoder().decode(buf.subarray(2, 2 + headerLen));
      if (!/Path:\s*audio/.test(header)) { if (seen.length < 8) seen.push('binary ' + header.slice(0, 80).replace(/\s+/g, ' ')); return; }
      const audio = buf.subarray(2 + headerLen);
      if (audio.length) { parts.push(audio.slice()); total += audio.length; }
    };
    // Handle frames strictly in order, even when one needs an async read.
    ws.addEventListener('message', (ev) => { chain = chain.then(() => handle(ev.data)).catch((e) => done(e)); });
    ws.addEventListener('close', (ev) => { chain.then(() => done(total ? null : new Error('Connection closed (' + ev.code + ' ' + (ev.reason || '') + ') [' + seen.slice(0, 8).join(' | ') + ']'))); });
    ws.addEventListener('error', () => done(new Error('Connection error')));

    // Same messages as node-edge-tts 1.2.12, which works with the new endpoint.
    ws.send('Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n' +
      '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}');
    ws.send(`X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n` +
      `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="fil-PH">` +
      `<voice name="${voiceName}"><prosody rate="${rate}" pitch="+0Hz" volume="+0%">${escapeXml(text)}</prosody></voice></speak>`);
  });
}

// ---- Sec-MS-GEC v2 token (same method as edge-tts / node-edge-tts) ----
const PREFIX = new TextEncoder().encode('Copyright (C) Microsoft Corporation. All rights reserved.');
const COEFFICIENTS = [
  [0xE82E91B1, 0xB32700D0], [0x44DE24C6, 0x88DFF51D], [0x3BEB65BC, 0x29514038], [0xC89C5933, 0xB328CBDF],
  [0x8D1EC211, 0xD405B4D5], [0x314EF5D5, 0x26E55F3C], [0xE92491B1, 0x607801C6], [0xF0A5B9D5, 0x82B2C1FB],
  [0x06064CF3, 0xFA51A3DA], [0xDA79FA60, 0x207CC464], [0xBED20560, 0x3C3C74F3], [0x89F9C9F8, 0xD2D14B61],
  [0x35FA38C6, 0xBB04A2C1], [0xCB49E3C6, 0xC5626167],
];
const mul = Math.imul;
const rol16 = (x) => ((x << 16) | (x >>> 16)) >>> 0;
const u32le = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const hex = (b) => [...b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();

function cs64Digest(data, sha) {
  const keyA = (u32le(sha, 0) | 1) >>> 0;
  const keyB = (u32le(sha, 4) | 1) >>> 0;
  const factors = [mul(keyA, 0x82893933) >>> 0, mul(keyB, 0x82893933) >>> 0];
  const terms = COEFFICIENTS.map(([c], i) => mul(c, factors[i % 2]) >>> 0);
  const offsets = COEFFICIENTS.map(([, o]) => o);
  const padded = new Uint8Array(Math.ceil((data.length + 1) / 8) * 8);
  padded.set(data, 1);
  for (let i = 0; i < padded.length / 4; i++) {
    const word = u32le(padded, i * 4);
    let term = mul(word, i % 2 === 0 ? keyA : keyB);
    let offset = mul(rol16(word), i % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
    if (i === 0) { term = (term + mul(0xF2F90B1A, factors[0])) >>> 0; offset = (offset + 0x0B1A0000) >>> 0; }
    terms.push(term >>> 0); offsets.push(offset >>> 0);
  }
  let swapAcc = 0, swapLast = 0, state = 0, acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i], y = terms[i + 1];
    let t = rol16((offsets[i] + x) >>> 0);
    let q = mul(t, 0x76F50F34);
    swapAcc += (mul(rol16(q), 0xC3EFEA97) + q) >>> 0;
    t = rol16((offsets[i + 1] + y) >>> 0);
    q = mul(t, 0x1881CE3C);
    swapLast = (mul(rol16(q), 0x35BD1EC9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;
    state = (mul(state, keyA) + x) >>> 0;
    for (const k of [0xCF98B111, 0x87085B9F, 0x12CEB96D, 0x257E1D83]) state = mul(rol16(state), k) >>> 0;
    acc += state;
    t = (mul(state, keyB) + y) >>> 0;
    t = mul(rol16(t), 0xA27416F5) >>> 0;
    t = mul(rol16(t), 0xD38396FF) >>> 0;
    state = mul(rol16(mul(rol16(t), 0x7C932B89)), 0xBFA49F69) >>> 0;
    acc = (acc + state) >>> 0;
  }
  const out = new Uint8Array(8), dv = new DataView(out.buffer);
  dv.setUint32(0, (swapLast ^ state) >>> 0, true);
  dv.setUint32(4, (swapAcc ^ acc) >>> 0, true);
  return out;
}

export async function secMsGec(unixSeconds = Date.now() / 1000) {
  const epoch = BigInt(Math.floor(unixSeconds)) + 11644473600n;
  const ticks = (epoch - (epoch % 300n)) * 10000000n;
  const data = new TextEncoder().encode(`${ticks}${TOKEN}`);
  const joined = new Uint8Array(PREFIX.length + data.length);
  joined.set(PREFIX, 0); joined.set(data, PREFIX.length);
  const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', joined));
  return hex(cs64Digest(data, sha)) + '-' + hex(sha);
}
