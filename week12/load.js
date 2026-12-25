import http from 'k6/http';
import { check } from 'k6';

const VUS = Number(__ENV.VUS || 30);
const URL = __ENV.URL || 'http://localhost:3000/v1/restaurants/1/menu';

export const options = {
  stages: [
    { duration: '30s', target: VUS },
    { duration: '1m',  target: VUS },
    { duration: '15s', target: 0 },
  ],
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  thresholds: { http_req_duration: ['p(95)<300'] },
};

export default function () {
  const r = http.get(URL);
  check(r, { 'status 200': (x) => x.status === 200 });
}
