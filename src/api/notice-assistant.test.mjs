import test from 'node:test';
import assert from 'node:assert/strict';
import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { createNoticeAssistant } from './notice-assistant.mjs';

const input = {
  page: 2, publicText: 'Class VII brings models on Friday.', sourceDigest: 'a'.repeat(64), language: 'hi',
};
const candidate = {
  facts: [{ topic: 'preparation', quote: input.publicText, dates: 'Friday', audience: 'Class VII' }],
  summary: 'Class VII brings models on Friday.', translation: 'कक्षा सात के विद्यार्थी शुक्रवार को मॉडल लाएँ।',
};
const respond = (notes, stopReason = 'end_turn') => ({
  stopReason, output: { message: { content: [{ text: JSON.stringify(notes) }] } },
});
const make = send => createNoticeAssistant({ client: { send }, modelId: 'test-model' });

test('Bedrock SDK draft retains verbatim evidence, translation and summary for a human only', async () => {
  const run = make(async command => {
    assert.ok(command instanceof ConverseCommand);
    assert.ok(command.input.inferenceConfig.maxTokens > 0);
    assert.deepEqual(JSON.parse(command.input.messages[0].content[0].text),
      { language: input.language, publicText: input.publicText });
    assert.equal(command.input.toolConfig, undefined);
    return respond(candidate);
  });
  assert.deepEqual(await run(input), { status: 'NEEDS_REVIEW', page: 2,
    sourceDigest: input.sourceDigest, language: 'hi', candidate });
});

test('model output cannot introduce decisions, approval flags, invented quotations or inferred dates', async () => {
  const [fact] = candidate.facts;
  for (const reply of [
    respond({ ...candidate, action: 'NO_CLASS' }), respond({ ...candidate, approved: true }),
    respond({ ...candidate, facts: [{ ...fact, quote: 'School is closed.' }] }),
    respond({ ...candidate, facts: [{ ...fact, dates: '2027-01-08' }] }),
    respond(candidate, 'max_tokens'), respond(candidate, 'guardrail_intervened'),
    { stopReason: 'end_turn', output: { message: { content: [{ text: '{' }] } } },
  ]) assert.deepEqual(await make(async () => reply)(input), { error: 'REVIEW_MANUALLY' });
});

test('extra family fields fail before SDK invocation, model errors stay private and no model is assumed', async () => {
  let calls = 0;
  const send = async () => { calls++; throw new Error('private details'); };
  assert.deepEqual(await make(send)({ ...input, children: [] }), { error: 'INVALID_PAGE' });
  assert.deepEqual(await createNoticeAssistant({ client: { send } })(input), { error: 'ASSISTANT_UNAVAILABLE' });
  assert.equal(calls, 0);
  assert.deepEqual(await make(send)(input), { error: 'ASSISTANT_UNAVAILABLE' });
  assert.equal(calls, 1);
});
