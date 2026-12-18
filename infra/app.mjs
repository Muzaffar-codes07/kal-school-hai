import { createHandler as createApiHandler } from '../src/api/handler.mjs';
import { StoreError } from '../src/store/errors.mjs';

const HTTP_STATUS = { SCHOOL_NOT_FOUND: 404, STORE_UNAVAILABLE: 503 };

export const createHandler = (store) => async (event, context) => {
  const reply = (statusCode, body) => ({
    statusCode,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'private, no-store',
      'x-request-id': context.awsRequestId,
    },
    body: JSON.stringify(body),
  });

  try {
    if (event.routeKey === 'GET /v1/schools/{schoolId}/status') {
      const head = await store.readHead(event.pathParameters.schoolId);
      if (!head) throw new StoreError('SCHOOL_NOT_FOUND');
      return reply(200, { schoolId: head.schoolId, revision: head.revision });
    }
    return createApiHandler(store)(event, context);
  } catch (error) {
    if (!HTTP_STATUS[error.code]) throw error;
    if (error.cause) console.error(error.code, error.cause.name);
    return reply(HTTP_STATUS[error.code], { error: error.code });
  }
};
