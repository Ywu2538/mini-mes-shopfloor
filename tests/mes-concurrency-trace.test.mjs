import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.mjs';
import { WorkOrderEngine } from '../server/mes/workorder-engine.mjs';
import { QualityTraceService } from '../server/mes/quality-trace.mjs';

async function withServer(fn) {
  const engine = new WorkOrderEngine();
  const qualityTrace = new QualityTraceService(engine);
  const srv = createApp({ engine, qualityTrace });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    return await fn(base, engine);
  } finally {
    srv.closeAllConnections?.();
    await new Promise((r) => srv.close(r));
  }
}

async function req(base, p, opts = {}) {
  const res = await fetch(`${base}${p}`, {
    ...opts,
    signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  return { status: res.status, data: await res.json() };
}

test('20 concurrent scan reports on WO-2026-002 (remaining=8) allow strictly 8 and block 12 with OVER_REPORT_BLOCKED', async () => {
  await withServer(async (base, engine) => {
    const start = engine.getWorkOrder('WO-2026-002');
    assert.equal(start.planQty - start.completedQty, 8);

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        req(base, '/api/work-orders/WO-2026-002/report', {
          method: 'POST',
          headers: { 'Idempotency-Key': `conc-rep-${i}` },
          body: JSON.stringify({
            processCode: 'P04', stationCode: 'ST-02-03', operatorName: '扫码员',
            goodQty: 1, sn: `SN-CONC-2612-${String(i).padStart(3, '0')}`,
          }),
        }),
      ),
    );

    const ok = results.filter((r) => r.status === 200);
    const overBlocked = results.filter((r) => r.status === 409 && r.data.code === 'OVER_REPORT_BLOCKED');
    assert.equal(ok.length, 8);
    assert.equal(overBlocked.length, 12);
    const after = engine.getWorkOrder('WO-2026-002');
    assert.equal(after.completedQty, 10);
    assert.equal(after.status, 'COMPLETED');
  });
});

test('Duplicate SN blocked (409 DUPLICATE_SN), Idempotency-Key replayed once, and forward material recall finds all downstream SNs', async () => {
  await withServer(async (base) => {
    const dup = await req(base, '/api/work-orders/WO-2026-002/report', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'dup-sn-key' },
      body: JSON.stringify({ processCode: 'P04', stationCode: 'ST-02-03', operatorName: '质检', goodQty: 1, sn: 'SN-MOD-2612-001' }),
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'DUPLICATE_SN');

    const r1 = await req(base, '/api/work-orders/WO-2026-002/report', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'idem-same-1' },
      body: JSON.stringify({ processCode: 'P04', stationCode: 'ST-02-03', operatorName: '质检', goodQty: 1, sn: 'SN-MOD-2612-099' }),
    });
    const r2 = await req(base, '/api/work-orders/WO-2026-002/report', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'idem-same-1' },
      body: JSON.stringify({ processCode: 'P04', stationCode: 'ST-02-03', operatorName: '质检', goodQty: 1, sn: 'SN-MOD-2612-099' }),
    });
    assert.equal(r1.status, 200);
    assert.equal(r2.data.idempotentReplay, true);

    const recall = await req(base, '/api/recall?materialLot=MAT-PCB-2612A');
    assert.equal(recall.status, 200);
    assert.ok(recall.data.affectedSns.includes('SN-MOD-2612-001'));
    assert.ok(recall.data.affectedSns.includes('SN-MOD-2612-099'));
    assert.ok(recall.data.affectedSns.includes('SN-GW-2612-001'));
  });
});
