// Phone preview for the reader test (demo/reader-test.md). No dependencies.
// The page and the mock only listen on 127.0.0.1, so a phone can't reach them. This serves both under
// one network address, so a phone on the same Wi-Fi or hotspot can open the page with the mock's
// fictional plan. It is a local mock session, not the real service.
//
// Usage, in three terminals:
//   npm run mock -- after
//   npm run web
//   node web/preview-lan.mjs [host] [port]   (default: this computer's network address, port 4180)
// Then open the printed address on the phone. If the computer has a firewall, allow only that network
// and port for the test, and remove the rule afterwards. For example, with ufw:
//   sudo ufw allow from <network>/<bits> to any port 4180 proto tcp
//   sudo ufw delete allow from <network>/<bits> to any port 4180 proto tcp
import { createServer, request } from 'node:http';
import { networkInterfaces } from 'node:os';

const addresses = Object.values(networkInterfaces()).flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
const host = process.argv[2] || addresses[0];
const port = Number(process.argv[3] || 4180);
if (!host) throw new Error('No network address found. Pass one: node web/preview-lan.mjs <host> [port]');

const origin = `http://${host}:${port}`;
const PAGE = { host: '127.0.0.1', port: Number(process.env.WEB_PORT || 4175) };
const MOCK = { host: '127.0.0.1', port: Number(process.env.MOCK_PORT || 4174) };
// The same line infra/publish-web.mjs fills in when D uploads the page.
const DEPLOYED = /^const DEPLOYED = '[^'\r\n]*';$/gm;

createServer((req, res) => {
  const path = new URL(req.url, origin).pathname;
  const target = path.startsWith('/v1/') ? MOCK : PAGE;
  const isConfig = target === PAGE && path === '/config.js';
  const headers = { ...req.headers, host: `${target.host}:${target.port}` };
  const upstream = request({ ...target, method: req.method, path: req.url, headers }, (up) => {
    if (!isConfig || up.statusCode !== 200) {
      res.writeHead(up.statusCode, up.headers);
      return up.pipe(res);
    }
    let body = '';
    up.setEncoding('utf8').on('data', (chunk) => { body += chunk; }).on('end', () => {
      if ((body.match(DEPLOYED) || []).length !== 1) {
        return res.writeHead(500).end('config.js should have exactly one DEPLOYED line');
      }
      body = body.replace(DEPLOYED, `const DEPLOYED = '${origin}';`);
      res.writeHead(200, { ...up.headers, 'content-length': Buffer.byteLength(body) }).end(body);
    });
  });
  upstream.on('error', () => {
    const missing = target === MOCK ? 'mock (npm run mock -- after)' : 'page (npm run web)';
    if (!res.headersSent) res.writeHead(502).end(`The ${missing} isn't running.`);
  });
  req.pipe(upstream);
}).listen(port, host, () => {
  console.log(`Reader-test preview (local mock, fictional data) | ${origin}`);
  const others = addresses.filter((a) => a !== host);
  if (others.length) console.log(`Other addresses on this computer: ${others.join(', ')}`);
});
