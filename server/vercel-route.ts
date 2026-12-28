export function restoreApiUrl(rawUrl: string): string {
  const url = new URL(rawUrl, 'https://internal.invalid');
  const route = url.searchParams.get('apiPath');
  if (route !== null) {
    url.searchParams.delete('apiPath');
    if (url.pathname === '/api/index') url.pathname = `/api/${route.replace(/^\/+/, '')}`;
    return `${url.pathname}${url.search}`;
  }
  return rawUrl;
}
