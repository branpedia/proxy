// Edge Runtime — mendukung streaming video & Range Requests
export const config = { runtime: 'edge' };

const ALLOWED_HOSTS = [
  'cdn-stable.nanimeid.xyz',
  'nanimeid.xyz',
  // tambahkan domain lain jika perlu
];

const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailers', 'transfer-encoding', 'upgrade', 'host',
  'content-encoding', 'content-length',
]);

function jsonError(message, status = 400) {
  return new Response(JSON.stringify({ ok: false, error: message }), {
    status,
    headers: {
      'content-type': 'application/json',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD, OPTIONS',
      'access-control-allow-headers': '*',
    },
  });
}

export default async function handler(request) {
  // Preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, HEAD, OPTIONS',
        'access-control-allow-headers': '*',
      },
    });
  }

  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get('url');

  if (!targetUrl) return jsonError('Parameter "url" wajib diisi');

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return jsonError('URL tidak valid');
  }

  if (!/^https?:$/.test(parsed.protocol)) {
    return jsonError('Hanya http/https yang diizinkan');
  }

  if (!ALLOWED_HOSTS.includes(parsed.hostname)) {
    return jsonError(`Host tidak diizinkan: ${parsed.hostname}`, 403);
  }

  // Teruskan header yang relevan ke upstream
  const upstreamHeaders = new Headers();
  const range = request.headers.get('range');
  if (range) upstreamHeaders.set('range', range);

  upstreamHeaders.set('user-agent',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/120.0 Safari/537.36');
  upstreamHeaders.set('referer', 'https://nanimeid.xyz/');
  upstreamHeaders.set('accept', '*/*');
  upstreamHeaders.set('accept-language', 'id-ID,id;q=0.9,en;q=0.8');

  try {
    const upstream = await fetch(targetUrl, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      redirect: 'follow',
    });

    if (!upstream.ok && upstream.status !== 206) {
      return jsonError(`Upstream error: HTTP ${upstream.status}`, upstream.status);
    }

    // Bangun header respons
    const responseHeaders = new Headers();
    for (const [key, value] of upstream.headers.entries()) {
      if (HOP_BY_HOP.has(key.toLowerCase())) continue;
      responseHeaders.set(key, value);
    }

    // CORS + caching hints
    responseHeaders.set('access-control-allow-origin', '*');
    responseHeaders.set('access-control-allow-methods', 'GET, HEAD, OPTIONS');
    responseHeaders.set('access-control-expose-headers',
      'content-length, content-range, accept-ranges');
    responseHeaders.set('cache-control', 'no-store');

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    return jsonError(`Proxy fetch failed: ${err.message}`, 502);
  }
}
