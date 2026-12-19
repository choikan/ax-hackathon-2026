import test from 'node:test';
import assert from 'node:assert/strict';
import { access, approvedScan, canReadReceipt, databaseConfig, employeeScope } from './access';
import { proofPath, validProof } from './proof';

const password = 'synthetic-password-never-production';
const admin = { username: 'admin-test', password, role: 'admin' };
const employee = { username: 'emp-test', password, role: 'employee', employeeId: '12:synthetic' };
const req = (username?: string, p = password, origin?: string) => new Request('https://app.invalid/api/receipts', {
  method: 'POST', headers: { ...(username ? { authorization: 'Basic ' + btoa(username + ':' + p) } : {}), ...(origin ? { origin } : {}) },
});
const status = (x: unknown) => x instanceof Response ? x.status : 200;
function setup() {
  process.env.AX_DATA_MODE = 'private';
  process.env.AX_PRIVATE_USERS_JSON = JSON.stringify([admin, employee]);
}
test('설정이 없는 API는 잠긴다', async () => {
  delete process.env.AX_DATA_MODE;
  assert.equal(status(await access(req())), 503);
  assert.throws(() => databaseConfig());
});
test('실제 데이터 접근 계정·역할·소유권 확인', async () => {
  setup();
  assert.equal(status(await access(req())), 401);
  assert.equal(status(await access(req('admin-test', 'wrong'))), 401);
  const a = await access(req('emp-test')); assert.ok(!(a instanceof Response));
  assert.equal(employeeScope(a), '12:synthetic');
  assert.equal(canReadReceipt(a, '13:other'), false);
  assert.equal(status(await access(req('emp-test'), true)), 403);
  assert.equal(status(await access(req('admin-test'), true)), 200);
  assert.equal(status(await access(req('admin-test', password, 'https://evil.invalid'))), 403);
});
test('공개 demo DB는 기존 실데이터 DB로 대체하지 않는다', async () => {
  process.env.AX_DATA_MODE = 'demo';
  process.env.SUPABASE_URL = 'https://private.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture';
  delete process.env.AX_DEMO_SUPABASE_URL;
  delete process.env.AX_DEMO_SUPABASE_SERVICE_ROLE_KEY;
  assert.throws(() => databaseConfig());
  process.env.AX_DEMO_SUPABASE_URL = 'https://private.invalid';
  process.env.AX_DEMO_SUPABASE_SERVICE_ROLE_KEY = 'fixture-demo';
  assert.throws(() => databaseConfig());
  process.env.AX_DEMO_SUPABASE_URL = 'https://demo.invalid';
  assert.equal(databaseConfig().url, 'https://demo.invalid');
  assert.equal(approvedScan(), false);
  assert.equal(status(await access(req())), 200);
});
test('승인 주소 일치와 사내 모드에서만 전체 이미지 AI 활성화', () => {
  setup();
  process.env.RECEIPT_FULL_SCAN_AI = '1';
  process.env.AI_PROVIDER = 'openai';
  process.env.AI_API_KEY = 'fixture';
  process.env.AI_BASE_URL = 'https://external.invalid/v1';
  process.env.AX_APPROVED_AI_BASE_URL = 'https://approved.invalid/v1';
  assert.equal(approvedScan(), false);
  process.env.AI_BASE_URL = 'https://approved.invalid/v1/';
  assert.equal(approvedScan(), true);
  process.env.AX_DATA_MODE = 'demo';
  assert.equal(approvedScan(), false);
});
test('사내 업로드 경로를 다른 계정이 등록할 수 없다', async () => {
  setup();
  const a = await access(req('emp-test')); const b = await access(req('admin-test'));
  assert.ok(!(a instanceof Response) && !(b instanceof Response));
  const hash = 'a'.repeat(64), path = proofPath(a, hash, 'jpg');
  assert.equal(validProof(a, path, hash), true);
  assert.equal(validProof(b, path, hash), false);
  assert.equal(validProof(a, '../../other.jpg', hash), false);
});
