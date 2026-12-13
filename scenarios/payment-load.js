// k6 load scenario for spring-payment-api-lab (append-only ledger).
//
// Each iteration is one user journey against a FRESH user (unique userId +
// idempotency keys per iteration, so re-runs never collide):
//   POST /ledger/entries {direction:"in",  amountCents:10000}
//   POST /ledger/entries {direction:"out", amountCents:2500}
//   GET  /ledger/balance?userId=...        -> balanceCents == 7500
// NOTE: RATE is iterations (journeys) per second; each iteration issues
// 3 HTTP requests. Writes are real ledger rows (append-only: no cleanup).
//
// Arrival-rate model (not VU-bound), same shape as k6-app-ping-lab.
// Stages: ramp up (10s) -> sustain at RATE for DURATION -> ramp down (5s).
//
// Env vars (k6 --env NAME=value; the pipeline runner sets them):
//   BASE_URL           default http://127.0.0.1:8082 (SSH tunnel to the pod)
//   RATE               journeys/second at sustain (default 10 = 30 req/s)
//   DURATION           sustain length, k6 duration syntax (default 60s)
//   PREALLOCATED_VUS   pre-allocated VUs (default 50)
//   MAX_VUS            max VUs if iterations queue up (default 200)
import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:8082').replace(/\/+$/, '');
const RATE = parseInt(__ENV.RATE || '10', 10);
const DURATION = __ENV.DURATION || '60s';
const PREALLOCATED_VUS = parseInt(__ENV.PREALLOCATED_VUS || '50', 10);
const MAX_VUS = parseInt(__ENV.MAX_VUS || '200', 10);

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const options = {
  scenarios: {
    payment_ramp: {
      executor: 'ramping-arrival-rate',
      startRate: Math.max(1, Math.round(RATE / 5)),
      timeUnit: '1s',
      preAllocatedVUs: PREALLOCATED_VUS,
      maxVUs: MAX_VUS,
      stages: [
        { duration: '10s', target: RATE },
        { duration: DURATION, target: RATE },
        { duration: '5s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<5000', 'p(99)<10000'],
    checks: ['rate>0.95'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export default function () {
  const userId = `k6-${__VU}-${__ITER}-${uuid()}`;

  const credit = http.post(
    `${BASE_URL}/ledger/entries`,
    JSON.stringify({ userId, direction: 'in', amountCents: 10000, idempotencyKey: uuid() }),
    { headers: JSON_HEADERS, tags: { endpoint: 'ledger-post' } },
  );
  check(credit, {
    'credit status is 200': (r) => r.status === 200,
    'credit direction is in': (r) => r.json('direction') === 'in',
    'credit amount is 10000': (r) => r.json('amountCents') === 10000,
    'credit userHash has 64 hex chars': (r) => (r.json('userHash') || '').length === 64,
  });

  const debit = http.post(
    `${BASE_URL}/ledger/entries`,
    JSON.stringify({ userId, direction: 'out', amountCents: 2500, idempotencyKey: uuid() }),
    { headers: JSON_HEADERS, tags: { endpoint: 'ledger-post' } },
  );
  check(debit, {
    'debit status is 200': (r) => r.status === 200,
    'debit direction is out': (r) => r.json('direction') === 'out',
    'debit amount is 2500': (r) => r.json('amountCents') === 2500,
  });

  const balance = http.get(`${BASE_URL}/ledger/balance?userId=${userId}`, {
    tags: { endpoint: 'ledger-balance' },
  });
  check(balance, {
    'balance status is 200': (r) => r.status === 200,
    'balance is 7500 cents': (r) => r.json('balanceCents') === 7500,
  });
}
