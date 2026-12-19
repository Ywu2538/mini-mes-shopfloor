import { FLOORS, PROCESSES } from './master-data.mjs';

const EXC_TRANSITIONS = {
  OPEN: ['ACKED'],
  ACKED: ['IN_PROGRESS'],
  IN_PROGRESS: ['CLOSED'],
  CLOSED: [],
};

const PROC_MAP = new Map(PROCESSES.map((p) => [p.code, p.name]));

function err(status, code, message) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

export class QualityTraceService {
  constructor(engine) {
    this.engine = engine;
    this.inspections = [];
    this.exceptions = new Map();
    this._excSeq = 1;
    this._inspSeq = 1;

    this._seedDefaultQualityData();
  }

  _seedDefaultQualityData() {
    if (this.engine.workOrders.has('WO-2026-002')) {
      this.recordInspection({
        orderNo: 'WO-2026-002', processCode: 'P03', sn: 'SN-MOD-2612-001',
        verdict: 'PASS', defectType: '', action: 'NONE', inspector: '林质检',
      });
      this.raiseException({
        orderNo: 'WO-2026-003', floor: '3F', processCode: 'P02',
        excType: '波峰焊锡温波动预警', qty: 1, reporter: '王焊接',
      });
    }
  }

  recordInspection({ orderNo, processCode = 'P04', sn = null, verdict = 'PASS', defectType = '', action = 'NONE', inspector = '质检员' }) {
    this.engine.getWorkOrder(orderNo);
    const v = String(verdict).toUpperCase();
    const act = String(action || 'NONE').toUpperCase();
    if (!['PASS', 'FAIL'].includes(v)) throw err(400, 'INVALID_VERDICT', '质检结论须为 PASS 或 FAIL');
    if (v === 'FAIL' && !['REWORK', 'SCRAP'].includes(act)) {
      throw err(400, 'INVALID_DEFECT_ACTION', '不合格品必须明确分流为 REWORK（返工）或 SCRAP（报废）');
    }

    const rec = Object.freeze({
      inspectionId: `QC-${String(this._inspSeq++).padStart(4, '0')}`,
      orderNo,
      processCode,
      processName: PROC_MAP.get(processCode) || processCode,
      sn,
      verdict: v,
      defectType: v === 'FAIL' ? (defectType || '外观/功能异常') : '',
      action: v === 'FAIL' ? act : 'NONE',
      inspector,
      createdAt: new Date().toISOString(),
    });
    this.inspections.push(rec);

    if (sn && this.engine.finishedSns.has(sn)) {
      const prev = this.engine.finishedSns.get(sn);
      this.engine.finishedSns.set(sn, Object.freeze({ ...prev, verdict: v === 'PASS' ? 'PASS' : act }));
    }
    return rec;
  }

  raiseException({ orderNo, floor = '2F', processCode = 'P02', excType = '设备/工艺异常', qty = 0, reporter = '操作员' }) {
    this.engine.getWorkOrder(orderNo);
    const excNo = `EXC-${String(this._excSeq++).padStart(4, '0')}`;
    const exc = {
      excNo,
      orderNo,
      floor,
      processCode,
      processName: PROC_MAP.get(processCode) || processCode,
      excType,
      qty: Number(qty) || 0,
      status: 'OPEN',
      reporter,
      handler: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.exceptions.set(excNo, exc);
    return { ...exc };
  }

  transitionException(excNo, nextStatus, handler = '班组长') {
    const exc = this.exceptions.get(excNo);
    if (!exc) throw err(404, 'EXCEPTION_NOT_FOUND', `异常单不存在：${excNo}`);
    const target = String(nextStatus || '').toUpperCase();
    const allowed = EXC_TRANSITIONS[exc.status] || [];
    if (!allowed.includes(target)) {
      throw err(409, 'INVALID_STATE', `安灯异常流转非法：不允许从 ${exc.status} 直接跳至 ${target}`);
    }
    exc.status = target;
    exc.handler = handler;
    exc.updatedAt = new Date().toISOString();
    return { ...exc };
  }

  listExceptions() {
    return Array.from(this.exceptions.values()).map((e) => ({ ...e })).reverse();
  }

  _buildOrderTrace(orderNo, snRecord = null) {
    const workOrder = this.engine.getWorkOrder(orderNo);
    const timeline = this.engine.reports.filter((r) => r.orderNo === orderNo);
    const inspections = this.inspections.filter((q) => q.orderNo === orderNo && (!snRecord || !q.sn || q.sn === snRecord.sn));
    const snList = Array.from(this.engine.finishedSns.values()).filter((s) => s.orderNo === orderNo);
    const materials = this.engine.materials
      .filter((m) => m.orderNo === orderNo)
      .map((m) => ({
        ...m,
        sourceOrder: m.sourceOrderNo && this.engine.workOrders.has(m.sourceOrderNo)
          ? this.engine.getWorkOrder(m.sourceOrderNo)
          : null,
      }));
    return { workOrder, snRecord, snList, timeline, inspections, materials };
  }

  traceBySn(sn) {
    const clean = String(sn || '').trim();
    const snRec = this.engine.finishedSns.get(clean);
    if (!snRec) throw err(404, 'SN_NOT_FOUND', `未找到成品序列号：${clean}`);
    return this._buildOrderTrace(snRec.orderNo, snRec);
  }

  traceByWorkOrder(orderNo) {
    return this._buildOrderTrace(String(orderNo || '').trim(), null);
  }

  traceByLot(batchNo) {
    const clean = String(batchNo || '').trim();
    const matched = Array.from(this.engine.workOrders.values()).filter((w) => w.batchNo === clean);
    if (!matched.length) throw err(404, 'LOT_NOT_FOUND', `未找到生产批次号：${clean}`);
    const primary = this._buildOrderTrace(matched[0].orderNo, null);
    return { ...primary, workOrders: matched };
  }

  /**
   * Forward recall: given a defective raw material lot, find every affected work order
   * (including downstream orders linked via sourceOrderNo) and every affected finished SN in O(N).
   */
  recallByMaterialLot(materialLot) {
    const lot = String(materialLot || '').trim();
    const affectedOrderSet = new Set(
      this.engine.materials.filter((m) => m.materialLot === lot).map((m) => m.orderNo),
    );
    // Propagate downstream if any order consumed a semi-finished order from affectedOrderSet
    let grew = true;
    while (grew) {
      grew = false;
      for (const m of this.engine.materials) {
        if (m.sourceOrderNo && affectedOrderSet.has(m.sourceOrderNo) && !affectedOrderSet.has(m.orderNo)) {
          affectedOrderSet.add(m.orderNo);
          grew = true;
        }
      }
    }
    const affectedOrders = Array.from(affectedOrderSet).map((no) => this.engine.getWorkOrder(no));
    const affectedSns = Array.from(this.engine.finishedSns.values())
      .filter((s) => affectedOrderSet.has(s.orderNo))
      .map((s) => s.sn);
    return { materialLot: lot, affectedOrders, affectedSns };
  }

  getFloorBoard() {
    const allOrders = this.engine.listWorkOrders();
    const openExceptions = this.listExceptions().filter((e) => e.status !== 'CLOSED');

    return FLOORS.map((f) => {
      const floorOrders = allOrders.filter((w) => w.floor === f.code);
      const todayQty = floorOrders.reduce((s, w) => s + w.completedQty, 0);
      const planQty = floorOrders.reduce((s, w) => s + w.planQty, 0);
      const rate = planQty > 0 ? Math.round((todayQty / planQty) * 100) : 0;
      return {
        floor: f.code,
        floorName: f.name,
        todayQty,
        planQty,
        rate,
        running: floorOrders.filter((w) => w.status !== 'COMPLETED'),
        exceptions: openExceptions.filter((e) => e.floor === f.code),
      };
    });
  }
}
