// Where the plan API lives.
// Locally the page uses the mock (npm run mock -- after). To try another API on your
// own machine, add ?api=<base URL> to the page address.
// Leave DEPLOYED empty here. When D uploads the page, infra/publish-web.mjs (#8) fills in
// the live API address. It replaces the first DEPLOYED declaration in this file, so keep
// that line as is and don't write the declaration out in a comment above it.
const LOCAL_MOCK = 'http://127.0.0.1:4174';
const DEPLOYED = '';

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);

function localOverride() {
  const value = new URLSearchParams(location.search).get('api');
  if (!value) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin + url.pathname : null;
  } catch {
    return null;
  }
}

export const API_BASE = ((isLocal && localOverride()) || (isLocal ? LOCAL_MOCK : DEPLOYED)).replace(/\/+$/, '');
