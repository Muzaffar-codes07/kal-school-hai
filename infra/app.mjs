// What Lambda runs. It answers the status check and passes everything else to the API.
import { answer as answerApi } from '../src/api/handler.mjs';
import { StoreError } from '../src/store/errors.mjs';

const HTTP_STATUS = { SCHOOL_NOT_FOUND: 404, STORE_UNAVAILABLE: 503 };

const answer = async (store, event) => {
  if (event.routeKey === 'GET /v1/schools/{schoolId}/status') {
    const head = await store.readHead(event.pathParameters.schoolId);
    if (!head) throw new StoreError('SCHOOL_NOT_FOUND');
    return { status: 200, body: { schoolId: head.schoolId, revision: head.revision } };
  }
  return answerApi(store, event);
};

export const createHandler = (store, log = console.log) => async (event, context) => {
  // One line per request, to match a reply's x-request-id. Never add what a family sent.
  const record = (status, { revision, error, cause }) =>
    log(JSON.stringify({ requestId: context.awsRequestId, route: event.routeKey, status, revision, error, cause }));

  const reply = ({ status, body, cause }) => {
    record(status, { ...body, cause });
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

  try {
    return reply(await answer(store, event));
  } catch (error) {
    const status = HTTP_STATUS[error.code];
    if (status) return reply({ status, body: { error: error.code }, cause: error.cause?.name });
    record(500, { error: error.name });
    throw error;
  }
};
