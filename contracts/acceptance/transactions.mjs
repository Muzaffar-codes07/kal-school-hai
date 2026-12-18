// Run explicitly from local.mjs. There is no live DynamoDB mode.
import { lostReplyTests } from '../../tests/integration/lost-replies.mjs';
import { storeContract } from '../../tests/integration/store-contract.mjs';
import { createTestStore, faultStores } from './store.mjs';

if (!faultStores) throw Error('Run node contracts/acceptance/local.mjs');
lostReplyTests('DynamoDB Local', faultStores);
storeContract('DynamoDB Local', createTestStore);
