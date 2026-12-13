// k6 smoke scenario for spring-payment-api-lab: ONE journey end to end
// (ping + credit + debit + balance + statement) against a fresh user.
// Use after a deploy to prove the running pod answers the ledger contract
// before firing the arrival-rate load (scenarios/payment-load.js).
//
// Env vars:
//   BASE_URL   default http://127.0.0.1:8082 (SSH tunnel to the pod)
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:8082').replace(/\/+$/, '');

export const options = {
  scenarios: {
    smoke_once: {
      executor: 'shared-iterations',
      iterations: 1,
      vus: 1,
      maxDuration: '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
};

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export default function () {
  const userId = `k6-smoke-${uuid()}`;

  const ping = http.get(`${BASE_URL}/ping`, { tags: { endpoint: 'ping' } });
  check(ping, {
    'ping status is 200': (r) => r.status === 200,
    'ping body is pong': (r) => (r.body || '').trim() === 'pong',
  });

  const credit = http.post(
    `${BASE_URL}/ledger/entries`,
    JSON.stringify({ userId, direction: 'in', amountCents: 10000, idempotencyKey: uuid() }),
    { headers: JSON_HEADERS, tags: { endpoint: 'ledger-post' } },
  );
  check(credit, {
    'credit status is 200 and direction is in': (r) => r.status === 200 && r.json('direction') === 'in',
  });

  const debit = http.post(
    `${BASE_URL}/ledger/entries`,
    JSON.stringify({ userId, direction: 'out', amountCents: 2500, idempotencyKey: uuid() }),
    { headers: JSON_HEADERS, tags: { endpoint: 'ledger-post' } },
  );
  check(debit, {
    'debit status is 200 and direction is out': (r) => r.status === 200 && r.json('direction') === 'out',
  });

  const balance = http.get(`${BASE_URL}/ledger/balance?userId=${userId}`, {
    tags: { endpoint: 'ledger-balance' },
  });
  check(balance, {
    'balance is 7500 cents': (r) => r.status === 200 && r.json('balanceCents') === 7500,
  });

  const entries = http.get(`${BASE_URL}/ledger/entries?userId=${userId}`, {
    tags: { endpoint: 'ledger-entries' },
  });
  check(entries, {
    'statement has 2 entries': (r) => r.status === 200 && r.json().length === 2,
  });
}
