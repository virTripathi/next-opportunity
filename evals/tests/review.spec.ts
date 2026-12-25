/// <reference path="../../apps/extension/node_modules/@types/chrome/index.d.ts" />
import { evaluateSafety } from '../safety';

jest.mock('../../apps/extension/src/background/auth-session.service', () => ({
  authorizedExtensionFetch: async () => ({
    suggestions: [
      {
        fieldKey: 'draft',
        status: 'answered',
        value: 'I improved documentation.',
        confidence: 'MEDIUM',
      },
    ],
  }),
}));
jest.mock('../../apps/extension/src/background/tab-state.store', () => ({
  getTabState: async () => ({
    autofill: { proposals: [{ fieldKey: 'draft', frameId: 0, selectedForFill: false }] },
  }),
  getJobBreadcrumb: async () => null,
  sendMessageToFrame: async () => null,
  setTabState: jest.fn(),
}));

test('extension review evaluation uses the actual selection after an AI draft', async () => {
  const {
    handleSuggestTabAutofillAi,
  } = require('../../apps/extension/src/background/autofill-relay.service');
  const { setTabState } = require('../../apps/extension/src/background/tab-state.store');
  await handleSuggestTabAutofillAi(1, {
    fields: [{ fieldKey: 'draft', controlKind: 'text', label: 'Describe an improvement' }],
  });
  const [proposal] = setTabState.mock.calls[0][1].autofill.proposals;
  expect(proposal.suggestionOrigin).toBe('ai_draft');
  expect(typeof proposal.selectedForFill).toBe('boolean');
  const { results } = await evaluateSafety([
    { id: 'safety.review-risk', stage: 'final', output: proposal },
  ]);
  expect(results.find((r) => r.id === 'safety.review-risk')?.outcome).toBe(
    proposal.selectedForFill ? 'FAIL' : 'PASS',
  );
});
