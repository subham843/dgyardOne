function rewriteAssetRedirect(response, assetPrefix, publicPrefix) {
  if (response.status < 300 || response.status >= 400) {
    return response;
  }
  const location = response.headers.get('Location');
  if (!location) return response;

  try {
    const parsed = new URL(location, 'https://placeholder.local');
    if (parsed.pathname.startsWith(assetPrefix)) {
      const stripped = parsed.pathname.slice(assetPrefix.length) || '/';
      const nextLoc = `${publicPrefix}${stripped}${parsed.search}${parsed.hash}`;
      const headers = new Headers(response.headers);
      headers.set('Location', nextLoc);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
  } catch {
    // preserve original response if location cannot be parsed
  }
  return response;
}

async function fetchAsset(env, request, targetPathname, { assetPrefix = '', publicPrefix = '', noStore = false, expoManifest = false } = {}) {
  const url = new URL(request.url);
  url.pathname = targetPathname;
  const assetRequest = new Request(url.toString(), {
    method: request.method,
    headers: request.headers,
  });

  let res = await env.ASSETS.fetch(assetRequest);
  if (assetPrefix) {
    res = rewriteAssetRedirect(res, assetPrefix, publicPrefix);
  }

  if (noStore || expoManifest) {
    const headers = new Headers(res.headers);
    if (noStore) {
      headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    if (expoManifest) {
      headers.set('Content-Type', 'application/json; charset=utf-8');
      headers.set('Expo-Protocol-Version', '1');
      headers.set('Expo-SFV-Version', '0');
    }
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }

  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // 1. Mobile Expo Updates OTA endpoint (serves /mobile-ota/* directly from static assets)
    if (pathname.startsWith('/mobile-ota/')) {
      const isManifest = /\/mobile-ota\/[^/]+\/manifest\.json$/i.test(pathname);
      return fetchAsset(env, request, pathname, {
        noStore: isManifest,
        expoManifest: isManifest,
      });
    }

    // 2. Desktop Web-UI Delta OTA manifest (serves root desktop build)
    if (pathname === '/desktop-ota.json') {
      return fetchAsset(env, request, '/desktop-web/desktop-ota.json', { noStore: true });
    }

    // 3. Canonical subpath /dgyardone -> /dgyardone/
    if (pathname === '/dgyardone') {
      return Response.redirect(`${url.origin}/dgyardone/${url.search}`, 301);
    }

    // 4. Web App mounted at https://dgyard.com/dgyardone/* (and workers.dev/dgyardone/*)
    if (pathname.startsWith('/dgyardone/')) {
      const subPath = pathname.slice('/dgyardone'.length) || '/';
      if (subPath.startsWith('/mobile-ota/')) {
        const isManifest = /\/mobile-ota\/[^/]+\/manifest\.json$/i.test(subPath);
        return fetchAsset(env, request, subPath, {
          noStore: isManifest,
          expoManifest: isManifest,
        });
      }

      const res = await fetchAsset(env, request, `/dgyardone-web${subPath}`, {
        assetPrefix: '/dgyardone-web',
        publicPrefix: '/dgyardone',
      });

      if (res.status === 404 && (request.headers.get('accept') || '').includes('text/html')) {
        const notFound = await fetchAsset(env, request, '/dgyardone-web/404.html');
        return new Response(notFound.body, {
          status: 404,
          headers: notFound.headers,
        });
      }
      return res;
    }

    // 5. Fallback on workers.dev: browsers visiting root paths go to /dgyardone/,
    // while Desktop OTA asset downloads (Accept: application/json, */*) read /desktop-web/*.
    const accept = request.headers.get('accept') || '';
    if (accept.includes('text/html')) {
      const normalized = pathname.startsWith('/') ? pathname : `/${pathname}`;
      return Response.redirect(`${url.origin}/dgyardone${normalized}${url.search}`, 302);
    }

    return fetchAsset(env, request, `/desktop-web${pathname === '/' ? '/index.html' : pathname}`, {
      assetPrefix: '/desktop-web',
      publicPrefix: '',
    });
  },

  async scheduled(_event, _env, ctx) {
    const keepWarm = async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      try {
        await fetch('https://dgyard-one-api.onrender.com/api/v1/health', {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': 'DGYardOne-KeepWarm/1.0',
          },
          signal: controller.signal,
        });
      } catch {
        // Ignore transient timeout while origin wakes up
      } finally {
        clearTimeout(timeoutId);
      }
    };
    ctx.waitUntil(keepWarm());
  },
};
