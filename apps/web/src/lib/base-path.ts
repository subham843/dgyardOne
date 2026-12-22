export const WEB_BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');

export function withBasePath(path: string): string {
  if (!path) return WEB_BASE_PATH || '/';
  if (/^https?:\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) {
    return path;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (!WEB_BASE_PATH) return normalized;
  if (normalized === WEB_BASE_PATH || normalized.startsWith(`${WEB_BASE_PATH}/`)) {
    return normalized;
  }
  return `${WEB_BASE_PATH}${normalized}`;
}

export function stripBasePath(pathname: string): string {
  if (!WEB_BASE_PATH) return pathname || '/';
  if (pathname === WEB_BASE_PATH) return '/';
  if (pathname.startsWith(`${WEB_BASE_PATH}/`)) {
    return pathname.slice(WEB_BASE_PATH.length) || '/';
  }
  return pathname || '/';
}
