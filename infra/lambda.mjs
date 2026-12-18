import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { createDynamoStore } from '../src/store/dynamodb.mjs';
import { createHandler } from './app.mjs';

export const handler = createHandler(
  createDynamoStore({ client: new DynamoDBClient({}), table: process.env.TABLE_NAME }),
);
