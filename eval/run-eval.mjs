import fs from 'node:fs';
import path from 'node:path';
import { WorkOrderEngine } from '../server/mes/workorder-engine.mjs';
import { QualityTraceService } from '../server/mes/quality-trace.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { scenarios } = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'trace-scenarios.json'), 'utf8'));

let passed = 0;
for (const sc of scenarios) {
  const eng = new WorkOrderEngine();
  const qt = new QualityTraceService(eng);
  let ok = false;

  if (sc.action === 'create_and_dispatch') {
    const w = eng.createWorkOrder({ orderNo: 'WO-E1', productName: '测品', batchNo: 'B1', floor: '2F', planQty: 3 });
    const d = eng.dispatchWorkOrder('WO-E1', 'ST-02-01', 'A');
    ok = w.status === 'PLANNED' && d.status === 'DISPATCHED';
  } else if (sc.action === 'report_before_dispatch_block') {
    eng.createWorkOrder({ orderNo: 'WO-E2', productName: '测品', batchNo: 'B2', floor: '2F', planQty: 3 });
    try { eng.reportProduction({ orderNo: 'WO-E2', goodQty: 1 }); } catch (e) { ok = e.code === 'NOT_DISPATCHED'; }
  } else if (sc.action === 'over_report_block') {
    try { eng.reportProduction({ orderNo: 'WO-2026-002', goodQty: 99 }); } catch (e) { ok = e.code === 'OVER_REPORT_BLOCKED'; }
  } else if (sc.action === 'duplicate_sn_block') {
    try { eng.reportProduction({ orderNo: 'WO-2026-002', goodQty: 1, sn: 'SN-MOD-2612-001' }); } catch (e) { ok = e.code === 'DUPLICATE_SN'; }
  } else if (sc.action === 'idempotent_report') {
    eng.reportProduction({ orderNo: 'WO-2026-002', goodQty: 1, sn: 'SN-IDEM-1', idempotencyKey: 'ik-1' });
    const r2 = eng.reportProduction({ orderNo: 'WO-2026-002', goodQty: 1, sn: 'SN-IDEM-1', idempotencyKey: 'ik-1' });
    ok = r2.idempotentReplay === true && eng.getWorkOrder('WO-2026-002').completedQty === 3;
  } else if (sc.action === 'auto_complete_on_plan') {
    eng.createWorkOrder({ orderNo: 'WO-E6', productName: '测品', batchNo: 'B6', floor: '2F', planQty: 2 });
    eng.dispatchWorkOrder('WO-E6', 'ST-02-01', 'A');
    eng.reportProduction({ orderNo: 'WO-E6', goodQty: 2, sn: 'SN-E6-1' });
    ok = eng.getWorkOrder('WO-E6').status === 'COMPLETED';
  } else if (sc.action === 'qc_rework_scrap_split') {
    let invalidBlocked = false;
    try { qt.recordInspection({ orderNo: 'WO-2026-002', verdict: 'FAIL', action: 'NONE' }); } catch (e) { invalidBlocked = e.code === 'INVALID_DEFECT_ACTION'; }
    const rw = qt.recordInspection({ orderNo: 'WO-2026-002', sn: 'SN-MOD-2612-002', verdict: 'FAIL', action: 'REWORK' });
    ok = invalidBlocked && rw.action === 'REWORK';
  } else if (sc.action === 'andon_invalid_jump_block') {
    const e = qt.raiseException({ orderNo: 'WO-2026-002', floor: '2F', processCode: 'P01', excType: '缺料', qty: 1 });
    try { qt.transitionException(e.excNo, 'CLOSED', 'X'); } catch (err) { ok = err.code === 'INVALID_STATE'; }
  } else if (sc.action === 'andon_full_loop') {
    const e = qt.raiseException({ orderNo: 'WO-2026-002', floor: '2F', processCode: 'P01', excType: '治具松动', qty: 1 });
    qt.transitionException(e.excNo, 'ACKED', '班长');
    qt.transitionException(e.excNo, 'IN_PROGRESS', '机修');
    const fin = qt.transitionException(e.excNo, 'CLOSED', '质检');
    ok = fin.status === 'CLOSED';
  } else if (sc.action === 'trace_by_sn_upstream') {
    const tr = qt.traceBySn('SN-MOD-2612-001');
    ok = tr.workOrder.orderNo === 'WO-2026-002' && tr.materials.some((m) => m.sourceOrderNo === 'WO-2026-001');
  } else if (sc.action === 'recall_by_material_lot') {
    const rc = qt.recallByMaterialLot('MAT-PCB-2612A');
    ok = rc.affectedSns.includes('SN-MOD-2612-001') && rc.affectedSns.includes('SN-GW-2612-001');
  } else if (sc.action === 'floor_big_screen_board') {
    const floors = qt.getFloorBoard();
    ok = floors.length >= 2 && floors.every((f) => typeof f.rate === 'number');
  }

  if (ok) passed += 1;
  else console.error(`❌ Scenario failed: ${sc.id} ${sc.name}`);
}

const pct = Math.round((passed / scenarios.length) * 100);
console.log(`MES Eval: ${passed}/${scenarios.length} (${pct}%)`);
if (passed !== scenarios.length) process.exit(1);
console.log('✅ MES Concurrency, Andon & Dual-Track Traceability Gate PASS (100%)');
