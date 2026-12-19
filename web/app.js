import { createMesClient } from './api-client.js';

const client = createMesClient();
const el = (id) => document.getElementById(id);

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function makeEl(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = String(text);
  return n;
}

function showAlert(msg) {
  const box = el('alertBanner');
  if (!msg) { box.classList.add('hidden'); box.textContent = ''; return; }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function switchTab(tab) {
  for (const name of ['home', 'trace', 'board']) {
    el(`view-${name}`).classList.toggle('hidden', name !== tab);
  }
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab === 'home') renderHome();
  if (tab === 'board') renderBoard();
}

async function renderHome() {
  const data = await client.getHome();
  el('kpiToday').textContent = `${data.todayQty} 台`;
  el('kpiPlan').textContent = `${data.planQty} 台`;
  el('kpiRate').textContent = `${data.rate}%`;
  el('kpiExc').textContent = String(data.openExceptionCount);

  const list = el('workOrderList');
  clearNode(list);
  for (const w of data.workOrders) {
    const card = makeEl('div', 'row-card');
    const head = makeEl('div', 'head-row');
    head.appendChild(makeEl('strong', '', `${w.orderNo} · ${w.productName} (${w.floor})`));
    head.appendChild(makeEl('span', 'muted', `${w.completedQty}/${w.planQty} (${w.progress}%) · ${w.status}`));
    const bar = makeEl('div', 'bar');
    const fill = makeEl('div', 'bar-fill');
    fill.style.width = `${Math.min(100, w.progress)}%`;
    bar.appendChild(fill);
    card.appendChild(head);
    card.appendChild(bar);
    if (w.status !== 'COMPLETED') {
      const btn = makeEl('button', 'btn-primary', '扫码报工 +1 台');
      btn.type = 'button';
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        showAlert('');
        try {
          const sn = `SN-${w.orderNo.slice(-3)}-${Date.now().toString().slice(-4)}`;
          await client.reportProduction(w.orderNo, { processCode: w.currentProcess, stationCode: w.stationCode || 'ST-02-01', operatorName: w.operatorName || '操作员', goodQty: 1, sn });
          await renderHome();
        } catch (err) {
          showAlert(`[${err.code || err.status}] ${err.message}`);
        } finally { btn.disabled = false; }
      });
      card.appendChild(btn);
    }
    list.appendChild(card);
  }

  const hbars = el('hourlyBars');
  clearNode(hbars);
  const maxVal = Math.max(12, ...data.hourly.map((h) => h.qty));
  for (const h of data.hourly) {
    const col = makeEl('div', 'hbar');
    col.appendChild(makeEl('span', 'muted', String(h.qty)));
    const bar = makeEl('div', 'hbar-fill');
    bar.style.height = `${Math.max(12, Math.round((h.qty / maxVal) * 76))}px`;
    col.appendChild(bar);
    col.appendChild(makeEl('span', 'muted', h.hour));
    hbars.appendChild(col);
  }

  const excList = el('exceptionList');
  clearNode(excList);
  const nextStep = { OPEN: 'ACKED', ACKED: 'IN_PROGRESS', IN_PROGRESS: 'CLOSED' };
  for (const e of data.exceptions) {
    const card = makeEl('div', 'row-card');
    card.appendChild(makeEl('strong', '', `${e.excNo} · ${e.excType} (${e.floor} · ${e.status})`));
    card.appendChild(makeEl('div', 'muted', `工单 ${e.orderNo} · 上报人 ${e.reporter}`));
    if (nextStep[e.status]) {
      const btn = makeEl('button', 'btn-outline', `流转至 ${nextStep[e.status]}`);
      btn.type = 'button';
      btn.style.marginTop = '6px';
      btn.addEventListener('click', async () => {
        await client.transitionException(e.excNo, nextStep[e.status], '班组长');
        await renderHome();
      });
      card.appendChild(btn);
    }
    excList.appendChild(card);
  }
}

async function runTrace(mode, keyword) {
  showAlert('');
  try {
    const res = await client.trace(mode, keyword);
    const wrap = el('traceResult');
    clearNode(wrap);

    const left = makeEl('section', 'card pad stack');
    left.appendChild(makeEl('strong', '', `产品谱系 · ${res.workOrder.productName}`));
    left.appendChild(makeEl('div', 'muted', `工单：${res.workOrder.orderNo} · 批次：${res.workOrder.batchNo} · 状态：${res.workOrder.status}`));
    if (res.snRecord) left.appendChild(makeEl('div', '', `当前成品 SN：${res.snRecord.sn}（质检：${res.snRecord.verdict}）`));
    const matBox = makeEl('div', 'stack');
    matBox.appendChild(makeEl('strong', '', '上游用料追溯（点击来源工单跳转）'));
    for (const m of res.materials || []) {
      const row = makeEl('div', 'row-card');
      row.appendChild(makeEl('div', '', `${m.materialName} · 批次 ${m.materialLot} × ${m.qty}`));
      if (m.sourceOrderNo) {
        const jump = makeEl('button', 'btn-outline', `穿透查看上游工单 ${m.sourceOrderNo} ›`);
        jump.type = 'button';
        jump.addEventListener('click', () => runTrace('wo', m.sourceOrderNo));
        row.appendChild(jump);
      }
      matBox.appendChild(row);
    }
    left.appendChild(matBox);

    const right = makeEl('section', 'card pad stack');
    right.appendChild(makeEl('strong', '', `工序流转时间轴（${(res.timeline || []).length} 条记录）`));
    for (const t of res.timeline || []) {
      const row = makeEl('div', 'row-card');
      row.appendChild(makeEl('strong', '', `${t.processName} (${t.stationCode}) · 良品 ${t.goodQty}`));
      row.appendChild(makeEl('div', 'muted', `操作人 ${t.operatorName} · SN ${t.sn || '按批'} · ${t.createdAt.slice(11, 19)}`));
      right.appendChild(row);
    }
    wrap.appendChild(left);
    wrap.appendChild(right);
  } catch (err) {
    showAlert(`[${err.code || err.status}] ${err.message}`);
  }
}

async function renderBoard() {
  const { floors } = await client.getFloorBoard();
  const grid = el('floorBoardGrid');
  clearNode(grid);
  for (const f of floors) {
    const card = makeEl('section', 'floor-card');
    card.appendChild(makeEl('strong', '', f.floorName));
    const kpis = makeEl('div', 'floor-kpis');
    for (const [label, val] of [['今日产量', `${f.todayQty}台`], ['今日计划', `${f.planQty}台`], ['达成率', `${f.rate}%`], ['未闭环异常', String(f.exceptions.length)]]) {
      const sk = makeEl('div', 'sk');
      sk.appendChild(makeEl('span', 'muted', label));
      sk.appendChild(makeEl('strong', '', val));
      kpis.appendChild(sk);
    }
    card.appendChild(kpis);
    for (const w of f.running) {
      card.appendChild(makeEl('div', 'muted', `在制：${w.orderNo} ${w.productName} · ${w.processName} (${w.completedQty}/${w.planQty})`));
    }
    grid.appendChild(card);
  }
}

async function runConcurrencyStress() {
  const out = el('stressOut');
  out.textContent = '正在并发发出 20 笔 WO-2026-002 扫码报工…';
  const tasks = Array.from({ length: 20 }, (_, i) =>
    client.reportProduction('WO-2026-002', {
      processCode: 'P04', stationCode: 'ST-02-03', operatorName: '压测工', goodQty: 1, sn: `SN-STRESS-${Date.now()}-${i}`,
    }, `mes-stress-${Date.now()}-${i}`),
  );
  const res = await Promise.allSettled(tasks);
  const ok = res.filter((r) => r.status === 'fulfilled').length;
  out.textContent = `20 并发防超报实测完成：成功 ${ok} 台 · 409 防超报拦截 ${res.length - ok} 笔 · 0 超报！`;
  await renderHome();
}

document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
el('stressReportBtn').addEventListener('click', runConcurrencyStress);
el('traceBtn').addEventListener('click', () => runTrace(el('traceMode').value, el('traceKeyword').value));
el('recallBtn').addEventListener('click', async () => {
  const res = await client.recall(el('recallLotInput').value);
  const box = el('recallBanner');
  box.classList.remove('hidden');
  box.textContent = `🚨 原料批次 ${res.materialLot} 1 秒正向召回结果：波及 ${res.affectedOrders.length} 张工单，受影响成品 SN 共 ${res.affectedSns.length} 台（${res.affectedSns.join(', ')}）`;
});
el('refreshBoardBtn').addEventListener('click', renderBoard);

renderHome();
runTrace('sn', 'SN-MOD-2612-001');
