// Test-only principals for the QA harness's chart_api (wave-2 auth model, Agent 8):
// X-API-Key → principal with roles, provisioned via CHART_API_PRINCIPALS. These keys
// exist only in this harness; nothing is read from the developer's environment.
export const E2E_KEYS = Object.freeze({
  author: 'qa-e2e-author-key-0123456789',
  reviewer: 'qa-e2e-reviewer-key-0123456789',
  approver: 'qa-e2e-approver-key-0123456789',
  operator: 'qa-e2e-operator-key-0123456789',
});

export const E2E_PRINCIPALS = Object.entries(E2E_KEYS).map(([role, key]) => ({ id: `qa-${role}`, roles: [role], key, kind: 'human' }));

/** Header for a role's principal. */
export const asRole = (role) => ({ 'X-API-Key': E2E_KEYS[role] });

/** A syntactically valid RSL-1 source the server compiles into an issued validation report. */
export const RSL_OK = 'ENTRY close > sma(close, 20)\n';
