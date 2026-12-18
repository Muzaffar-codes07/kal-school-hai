import { createMemoryStore } from '../../src/store/memory.mjs';
import { storeContract } from './store-contract.mjs';

storeContract('memory', () => createMemoryStore());
