// Start a fresh in-memory emulator and run the real API test files against it.
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createConnection, createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const head = git('rev-parse', 'HEAD');
if (git('status', '--porcelain')) throw Error('Use a clean checkout for reproducible acceptance results');
if (git('rev-parse', '--is-shallow-repository') === 'true') throw Error('The commit scan requires full history');
const home = process.env.DYNAMODB_LOCAL_HOME;
if (!home) throw Error('Set DYNAMODB_LOCAL_HOME to the directory containing DynamoDBLocal.jar');
const host = '127.0.0.1';
const socket = createServer().listen(0, host);
await once(socket, 'listening');
const { port } = socket.address();
await new Promise(resolve => socket.close(resolve));
const env = { PATH: process.env.PATH, HOME: home };
const db = spawn('java', ['-Djava.library.path=./DynamoDBLocal_lib', '-jar', 'DynamoDBLocal.jar',
  '-inMemory', '-sharedDb', '-disableTelemetry', '-port', String(port)], { cwd: home, env, stdio: 'inherit' });
const stop = () => db.kill();
process.once('exit', stop);
try {
  await once(db, 'spawn');
  for (let i = 0; ; i++) {
    if (db.exitCode !== null || i === 100) throw Error('DynamoDB Local did not start');
    const check = createConnection({ host, port });
    try {
      await once(check, 'connect');
      break;
    } catch {
      await wait(150);
    } finally {
      check.destroy();
    }
  }
  const tests = spawn(process.execPath, ['--test', '--test-reporter=spec',
    'contracts/acceptance/transactions.mjs',
    'src/api/reads.test.mjs', 'src/api/publication.test.mjs',
    'contracts/acceptance/trace.test.mjs', 'contracts/acceptance/proof.test.mjs'], {
    env: { ...env, KSH_LOCAL_PORT: String(port) }, stdio: 'inherit',
  });
  const [code] = await once(tests, 'exit');
  if (code !== 0 || db.exitCode !== null) throw Error('Acceptance run failed');
} finally {
  stop();
}
if (head !== git('rev-parse', 'HEAD') || git('status', '--porcelain')) throw Error('Checkout changed during tests');
const paths = git('ls-files', '-z').split('\0');
if (paths.some(path => /(^|\/)\.env($|\.)|\.(pem|p12|pdf|key)$|(^|\/)uploads\//i.test(path))) {
  throw Error('Potential private file in Git. Review tracked paths before sharing');
}
execFileSync('gitleaks', ['git', '--redact', '--no-banner', '--log-opts=' + head, '.'], { stdio: 'inherit' });
console.log('DynamoDB Local and Git secret scan passed for', head);
