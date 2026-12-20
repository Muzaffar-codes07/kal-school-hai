// Offline review helper. No credentials, cloud calls or writes.
import { readFileSync } from 'node:fs';
import { inspectPolicy, reviewedNotice } from '../../src/api/registry.mjs';

const [, , path, document] = process.argv;
const policy = JSON.parse(readFileSync(path ?? new URL('./policy.json', import.meta.url)));
const digest = inspectPolicy(policy);
const result = document === undefined
  ? { schoolId: policy.schoolId, version: policy.version, digest }
  : reviewedNotice(policy, document);
console.log(JSON.stringify(result, null, 2));
