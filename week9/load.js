import http from 'k6/http';
import { check } from 'k6';
export const options = {
  stages: [
    { duration: '30s', target: 50 },
    { duration: '1m',  target: 50 },
    { duration: '15s', target: 0 },
  ],
  thresholds: { http_req_duration: ['p(95)<300'] },
};
export default function () {
  const r = http.get('http://localhost:8080/v1/restaurants');
  check(r, { 'status 200': (x) => x.status === 200 });
}
