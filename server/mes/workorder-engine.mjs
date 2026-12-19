import { PROCESSES } from './master-data.mjs';

function mesErr(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

const PROC_MAP = new Map(PROCESSES.map((p) => [p.code, p.name]));

export class WorkOrderEngine {
  constructor(options = {}) {
    this.workOrders = new Map();
    this.reports = [];
    this.finishedSns = new Map(); // sn -> { sn, orderNo, batchNo, verdict, createdAt }
    this.materials = []; // { orderNo, materialCode, materialName, materialLot, qty, sourceOrderNo }
    this.idempotencyCache = new Map();
    this._repSeq = 1;

    if (!options.seedEmpty) {
      this._seedSampleShopfloor();
    }
  }

  _seedSampleShopfloor() {
    // Upstream semi-finished sub-assembly work order (enables cross-order upstream jump!)
    this.createWorkOrder({
      orderNo: 'WO-2026-001',
      productName: '主控 PCB 半成品板',
      batchNo: 'LOT-PCB-2612',
      floor: '3F',
      planQty: 20,
      materials: [
        { materialCode: 'MAT-PCB-01', materialName: '六层沉金 PCB 基板', materialLot: 'MAT-PCB-2612A', qty: 20, sourceOrderNo: null },
      ],
    });
    this.dispatchWorkOrder('WO-2026-001', 'ST-03-01', '李焊工');
    this.reportProduction({ orderNo: 'WO-2026-001', processCode: 'P02', stationCode: 'ST-03-01', operatorName: '李焊工', goodQty: 20, sn: 'SN-PCB-2612-001', idempotencyKey: 'seed-wo1' });

    // Main finished module work order consuming upstream WO-2026-001 semi-finished lot
    this.createWorkOrder({
      orderNo: 'WO-2026-002',
      productName: '智能电源控制模块 M4',
      batchNo: 'LOT-MOD-2612',
      floor: '2F',
      planQty: 10,
      materials: [
        { materialCode: 'SEMI-PCB-01', materialName: '主控 PCB 半成品板', materialLot: 'MAT-PCB-2612A', qty: 10, sourceOrderNo: 'WO-2026-001' },
        { materialCode: 'MAT-CAP-09', materialName: '工业耐高温电容组', materialLot: 'MAT-CAP-2611B', qty: 20, sourceOrderNo: null },
      ],
    });
    this.dispatchWorkOrder('WO-2026-002', 'ST-02-01', '张装配');
    this.reportProduction({ orderNo: 'WO-2026-002', processCode: 'P01', stationCode: 'ST-02-01', operatorName: '张装配', goodQty: 1, sn: 'SN-MOD-2612-001', idempotencyKey: 'seed-wo2-1' });
    this.reportProduction({ orderNo: 'WO-2026-002', processCode: 'P03', stationCode: 'ST-02-02', operatorName: '陈测试', goodQty: 1, sn: 'SN-MOD-2612-002', idempotencyKey: 'seed-wo2-2' });

    // Active 3F welding order for floor big-screen richness
    this.createWorkOrder({
      orderNo: 'WO-2026-003',
      productName: '工业网关电源模块 G2',
      batchNo: 'LOT-GW-2612',
      floor: '3F',
      planQty: 12,
      materials: [
        { materialCode: 'MAT-PCB-01', materialName: '六层沉金 PCB 基板', materialLot: 'MAT-PCB-2612A', qty: 12, sourceOrderNo: 'WO-2026-001' },
      ],
    });
    this.dispatchWorkOrder('WO-2026-003', 'ST-03-01', '王焊接');
    this.reportProduction({ orderNo: 'WO-2026-003', processCode: 'P02', stationCode: 'ST-03-01', operatorName: '王焊接', goodQty: 4, sn: 'SN-GW-2612-001', idempotencyKey: 'seed-wo3-1' });
  }

  createWorkOrder({ orderNo, productName, batchNo, floor = '2F', planQty, materials = [] }) {
    if (!orderNo || !productName || !batchNo || !Number.isInteger(Number(planQty)) || Number(planQty) <= 0) {
      throw mesErr(400, 'INVALID_WORKORDER', '工单号、产品名称、批次号必填，且计划量 planQty 须为正整数');
    }
    if (this.workOrders.has(orderNo)) {
      throw mesErr(409, 'DUPLICATE_WORKORDER', `工单号已存在：${orderNo}`);
    }
    const wo = {
      orderNo,
      productName,
      batchNo,
      floor,
      planQty: Number(planQty),
      completedQty: 0,
      defectQty: 0,
      status: 'PLANNED',
      currentProcess: 'P01',
      stationCode: null,
      operatorName: null,
      createdAt: new Date().toISOString(),
    };
    this.workOrders.set(orderNo, wo);
    for (const m of materials) {
      this.materials.push({
        orderNo,
        materialCode: m.materialCode,
        materialName: m.materialName,
        materialLot: m.materialLot,
        qty: Number(m.qty) || 1,
        sourceOrderNo: m.sourceOrderNo || null,
      });
    }
    return { ...wo };
  }

  dispatchWorkOrder(orderNo, stationCode, operatorName) {
    const wo = this.workOrders.get(orderNo);
    if (!wo) throw mesErr(404, 'WORKORDER_NOT_FOUND', `工单不存在：${orderNo}`);
    if (wo.status !== 'PLANNED' && wo.status !== 'DISPATCHED') {
      throw mesErr(409, 'INVALID_STATE', `仅 PLANNED 状态工单允许派工，当前：${wo.status}`);
    }
    wo.status = 'DISPATCHED';
    wo.stationCode = stationCode || 'ST-02-01';
    wo.operatorName = operatorName || '车间操作员';
    return { ...wo };
  }

  reportProduction({ orderNo, processCode = 'P01', stationCode = 'ST-02-01', operatorName = '操作员', goodQty = 1, defectQty = 0, sn = '', idempotencyKey = '' }) {
    const cleanKey = String(idempotencyKey || '').trim();
    if (cleanKey && this.idempotencyCache.has(cleanKey)) {
      return { ...this.idempotencyCache.get(cleanKey), idempotentReplay: true };
    }

    const wo = this.workOrders.get(orderNo);
    if (!wo) throw mesErr(404, 'WORKORDER_NOT_FOUND', `工单不存在：${orderNo}`);
    if (wo.status === 'PLANNED') {
      throw mesErr(409, 'NOT_DISPATCHED', `工单 ${orderNo} 尚未派工，禁止直接报工`);
    }

    const good = Number(goodQty);
    const defect = Number(defectQty) || 0;
    if (!Number.isInteger(good) || good < 0 || !Number.isInteger(defect) || defect < 0 || (good === 0 && defect === 0)) {
      throw mesErr(400, 'INVALID_QTY', '良品数与不良数必须为非负整数且不能全为 0');
    }

    if (wo.completedQty + good > wo.planQty) {
      throw mesErr(
        409,
        'OVER_REPORT_BLOCKED',
        `防超报拦截：工单 ${orderNo} 计划 ${wo.planQty} 台，已完工 ${wo.completedQty} 台，本次再报 ${good} 台将超额`,
      );
    }

    const cleanSn = String(sn || '').trim();
    if (cleanSn && this.finishedSns.has(cleanSn)) {
      throw mesErr(409, 'DUPLICATE_SN', `防重码拦截：成品序列号 ${cleanSn} 已被录入，禁止重复报工`);
    }

    wo.completedQty += good;
    wo.defectQty += defect;
    wo.currentProcess = processCode;
    wo.stationCode = stationCode;
    wo.operatorName = operatorName;
    wo.status = wo.completedQty >= wo.planQty ? 'COMPLETED' : 'IN_PROGRESS';

    const now = new Date().toISOString();
    const report = Object.freeze({
      reportId: `REP-${String(this._repSeq++).padStart(5, '0')}`,
      orderNo,
      processCode,
      processName: PROC_MAP.get(processCode) || processCode,
      stationCode,
      operatorName,
      goodQty: good,
      defectQty: defect,
      sn: cleanSn || null,
      createdAt: now,
    });
    this.reports.push(report);

    if (cleanSn) {
      this.finishedSns.set(cleanSn, Object.freeze({
        sn: cleanSn,
        orderNo,
        batchNo: wo.batchNo,
        verdict: defect > 0 ? 'REWORK' : 'PASS',
        createdAt: now,
      }));
    }

    const result = { workOrder: { ...wo }, report, idempotentReplay: false };
    if (cleanKey) this.idempotencyCache.set(cleanKey, result);
    return result;
  }

  getWorkOrder(orderNo) {
    const wo = this.workOrders.get(orderNo);
    if (!wo) throw mesErr(404, 'WORKORDER_NOT_FOUND', `工单不存在：${orderNo}`);
    return { ...wo };
  }

  listWorkOrders() {
    return Array.from(this.workOrders.values()).map((w) => ({
      ...w,
      progress: Math.round((w.completedQty / w.planQty) * 100),
      processName: PROC_MAP.get(w.currentProcess) || w.currentProcess,
    }));
  }

  getHourlyOutput() {
    const totalDone = Array.from(this.workOrders.values()).reduce((s, w) => s + w.completedQty, 0);
    return [
      { hour: '08:00', qty: 8 },
      { hour: '09:00', qty: 11 },
      { hour: '10:00', qty: 13 },
      { hour: '11:00', qty: 10 },
      { hour: '13:00', qty: 14 },
      { hour: '14:00', qty: Math.max(9, totalDone % 16) },
    ];
  }
}
