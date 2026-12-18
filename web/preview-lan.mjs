// Phone preview for the reader test (demo/reader-test.md). No dependencies.
// The page and the mock only listen on 127.0.0.1, so a phone can't reach them. This serves both under
// one network address, so a phone on the same Wi-Fi or hotspot can open the page with the mock's
// fictional plan. It is a local mock session, not the real service.
//
// Usage, in three terminals:
//   npm run mock -- after
//   npm run web
//   node web/preview-lan.mjs [address] [port]   (default: this computer's only network address, port 4180)
// Then open the printed address on the phone. If the computer has a firewall, let in only the test phone,
// and remove the rule afterwards. With ufw (the phone's address is in its Wi-Fi settings):
//   sudo ufw allow from <phone address> to <this address> port 4180 proto tcp
//   sudo ufw delete allow from <phone address> to <this address> port 4180 proto tcp
import { createServer, request } from 'node:http';
import { networkInterfaces } from 'node:os';

const addresses = Object.values(networkInterfaces()).flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
const [hostArg, portArg = '4180'] = process.argv.slice(2);
const stop = (message) => { console.error(message); process.exit(1); };
if (!hostArg && addresses.length !== 1) {
  stop(addresses.length
    ? `This computer has several network addresses (${addresses.join(', ')}). Pass the one the phone's network uses: node web/preview-lan.mjs <address>`
    : 'No network address found. Join the Wi-Fi or hotspot the phone uses.');
}
const host = hostArg || addresses[0];
if (!addresses.includes(host)) stop(`${host} isn't one of this computer's network addresses (${addresses.join(', ') || 'none'}).`);
const port = Number(portArg);
if (!Number.isInteger(port) || port < 1024 || port > 65535) stop(`The port should be a number from 1024 to 65535, not ${portArg}.`);

const origin = `http://${host}:${port}`;
const PAGE = { host: '127.0.0.1', port: Number(process.env.WEB_PORT || 4175), name: 'page (npm run web)' };
const MOCK = { host: '127.0.0.1', port: Number(process.env.MOCK_PORT || 4174), name: 'mock (npm run mock -- after)' };
// The same line infra/publish-web.mjs fills in when D uploads the page.
const DEPLOYED = /^const DEPLOYED = '[^'\r\n]*';$/gm;

// Headers that only apply to one connection, so they aren't passed on in either direction.
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'te', 'trailer',
  'upgrade', 'proxy-authenticate', 'proxy-authorization'];
function endToEnd(headers) {
  const named = String(headers.connection || '').split(',').map((h) => h.trim().toLowerCase());
  return Object.fromEntries(Object.entries(headers).filter(([k]) => !HOP_BY_HOP.includes(k) && !named.includes(k)));
}

createServer((req, res) => {
  let path;
  try {
    path = new URL(req.url, origin).pathname;
  } catch {
    return res.writeHead(400).end();
  }
  const target = path.startsWith('/v1/') ? MOCK : PAGE;
  const isConfig = target === PAGE && path === '/config.js';
  const rewrite = isConfig && req.method === 'GET';
  const headers = { ...endToEnd(req.headers), host: `${target.host}:${target.port}` };
  if (rewrite) headers['accept-encoding'] = 'identity';

  let upstream;
  let failed = false;
  const fail = () => {
    if (failed || res.writableEnded) return;
    failed = true;
    upstream.destroy();
    if (res.headersSent) return res.destroy();
    res.writeHead(502).end(`The ${target.name} isn't answering.`);
  };

  upstream = request({ ...target, method: req.method, path: req.url, headers, timeout: 10_000 }, (up) => {
    up.on('error', fail).on('close', () => { if (!up.complete) fail(); });
    const out = endToEnd(up.headers);
    if (!rewrite || up.statusCode !== 200) {
      if (isConfig) delete out['content-length']; // a HEAD length would describe the file before the rewrite
      res.writeHead(up.statusCode, out);
      return up.pipe(res);
    }
    let body = '';
    up.setEncoding('utf8').on('data', (chunk) => { body += chunk; }).on('end', () => {
      if ((body.match(DEPLOYED) || []).length !== 1) {
        return res.writeHead(500).end('config.js should have exactly one DEPLOYED line');
      }
      body = body.replace(DEPLOYED, `const DEPLOYED = '${origin}';`);
      delete out['content-length'];
      res.writeHead(200, { ...out, 'content-length': Buffer.byteLength(body) }).end(body);
    });
  });
  upstream.on('timeout', () => upstream.destroy(new Error('timed out'))).on('error', fail);
  res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
  req.pipe(upstream);
}).listen(port, host, () => {
  console.log(`Reader-test preview (local mock, fictional data) | ${origin}`);
});
