const rawBase = (import.meta.env.BASE_URL || '/').replace(/\/+$/u, '');
export const basePath = rawBase === '/' ? '' : rawBase;

export function withBase(path: string): string {
  if (!basePath || !path.startsWith('/') || path.startsWith('//')) return path;
  if (path === basePath || path.startsWith(basePath + '/')) return path;
  return basePath + path;
}

export function stripBase(pathname: string): string {
  if (!basePath) return pathname || '/';
  if (pathname === basePath) return '/';
  if (pathname.startsWith(basePath + '/')) return pathname.slice(basePath.length);
  return pathname || '/';
}
