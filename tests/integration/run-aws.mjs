// Sets the switch that works the same on Windows, Mac and Linux.
import { spawnSync } from 'node:child_process';

const { status } = spawnSync(process.execPath, ['--test', 'tests/integration/dynamodb-store.test.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, AWS_TESTS: '1' },
});
process.exit(status ?? 1);
