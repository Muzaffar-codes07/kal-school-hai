// Uploads the parent screen: SITE_ID=<SiteId> API_URL=<ApiUrl> node infra/publish-web.mjs [folder]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { webFiles } from './web-files.mjs';

const { SITE_ID, API_URL } = process.env;
if (!SITE_ID) throw new Error('Set SITE_ID to the SiteId the deploy printed.');

const site = ['--app-id', SITE_ID, '--branch-name', 'main'];
const amplify = (command, ...args) =>
  JSON.parse(execFileSync('aws', ['amplify', command, ...site, ...args, '--output', 'json'], { encoding: 'utf8' }));

const { files, skipped } = webFiles(process.argv[2] ?? 'web', API_URL);
const md5 = (body) => createHash('md5').update(body).digest('hex');
const fileMap = Object.fromEntries(files.map(({ name, body }) => [name, md5(body)]));
const { jobId, fileUploadUrls } = amplify('create-deployment', '--file-map', JSON.stringify(fileMap));
for (const { name, body } of files) {
  const res = await fetch(fileUploadUrls[name], { method: 'PUT', body });
  if (!res.ok) throw new Error(`Upload of ${name} failed with ${res.status}`);
  console.log('uploaded', name);
}
console.log('left out', skipped.join(', ') || 'nothing');

amplify('start-deployment', '--job-id', jobId);
for (let tries = 0; tries < 60; tries += 1) {
  const { status } = amplify('get-job', '--job-id', jobId).job.summary;
  if (status === 'SUCCEED') {
    console.log('live');
    process.exit();
  }
  if (['FAILED', 'CANCELLED'].includes(status)) throw new Error(`The upload ended as ${status}`);
  await sleep(2000);
}
throw new Error('The upload is still not live after two minutes.');
