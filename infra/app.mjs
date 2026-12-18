// What Lambda runs. The API answers every request, errors included. This adds the headers and the log line.
import { answer } from '../src/api/handler.mjs';

export const createHandler = (store, log = console.log) => async (event, context) => {
  const { status, body, cause } = await answer(store, event);
  const { revision, error } = body;
  // One line per request, to match a reply's x-request-id. Never add what a family sent.
  log(JSON.stringify({ requestId: context.awsRequestId, route: event.routeKey, status, revision, error, cause }));
  return {
    statusCode: status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'private, no-store',
      'x-request-id': context.awsRequestId,
    },
    body: JSON.stringify(body),
  };
};
