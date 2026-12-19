#!/usr/bin/env node
/**
 * SuperUnknown Course Pipeline #4 — Black-Box Verifier (mini-mes-shopfloor)
 * Zero external dependencies · Node 22+ ESM · Deterministic Red->Green checks.
 * DO NOT MODIFY THIS FILE — verified against checks/manifest.json SHA-256 in CI.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MANIFEST_PATH = path.join(ROOT, 'checks', 'manifest.json');
const SELF_PATH = path.join(ROOT, 'checks', 'verify.mjs');

function readText(rel) {
  const full = path.join(ROOT, rel);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function fail(mod, step, file, reason) {
  const err = new Error(reason);
  err.suMeta = { mod, step, file, reason };
  throw err;
}

function assertFileHas(mod, step, rel, patterns, minLen = 40) {
  const txt = readText(rel);
  if (!txt || txt.trim().length < minLen) {
    fail(mod, step, rel, `缺少文件或内容过短（需 >= ${minLen} 字符）：${rel}`);
  }
  for (const [desc, re] of patterns) {
    if (!re.test(txt)) fail(mod, step, rel, `${rel} 缺少必要内容：${desc}`);
  }
  return txt;
}

function emitFailure(err, mod, stack = 'ts') {
  const meta = err?.suMeta ?? { mod, step: 0, file: 'README.md', reason: err?.message || String(err) };
  const cleanReason = String(meta.reason).replace(/\r?\n/g, ' ').slice(0, 320);
  console.error(`::error file=${meta.file},title=SU_FAIL|${meta.mod}|step=${meta.step}|${stack}::${cleanReason}`);
  console.error(`❌ [${meta.mod}] Step ${meta.step || '?'} FAILED (${meta.file}): ${cleanReason}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      fs.appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `### ❌ ${meta.mod} (Step ${meta.step || '?'})\n- **File**: \`${meta.file}\`\n- **Reason**: ${cleanReason}\n\n`,
      );
    } catch { /* ignore */ }
  }
}

function checkIntegrity() {
  if (!fs.existsSync(MANIFEST_PATH)) throw new Error('Missing checks/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const actual = crypto.createHash('sha256').update(fs.readFileSync(SELF_PATH)).digest('hex');
  if (manifest.verifySha256 !== actual) throw new Error(`Integrity mismatch: expected ${manifest.verifySha256}, actual ${actual}`);
  console.log(`✅ Integrity verified (${actual.slice(0, 12)}…)`);
}

async function importFresh(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return null;
  return import(`${pathToFileURL(full).href}?t=${Date.now()}-${Math.random()}`);
}

async function withServer(fn) {
  const mod = await importFresh('server/index.mjs');
  if (!mod || typeof mod.createApp !== 'function') throw new Error('server/index.mjs 必须导出 createApp()');
  const srv = mod.createApp();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    return await fn(base);
  } finally {
    srv.closeAllConnections?.();
    await new Promise((r) => srv.close(r));
  }
}

async function reqJson(base, urlPath, opts = {}) {
  const res = await fetch(`${base}${urlPath}`, {
    ...opts,
    signal: AbortSignal.timeout(5000),
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  const txt = await res.text();
  let data = null;
  try { data = JSON.parse(txt); } catch { data = txt; }
  return { status: res.status, data };
}

const MODULES = {
  'mes-prd': [
    async () => {
      assertFileHas('mes-prd', 1, 'docs/prd.md', [
        ['工序、工位与工单模型', /(工序|工位|工单|workOrder)/i],
        ['工单状态流转', /PLANNED[\s\S]{0,60}DISPATCHED[\s\S]{0,60}IN_PROGRESS[\s\S]{0,60}COMPLETED/i],
      ], 120);
    },
    async () => {
      assertFileHas('mes-prd', 2, 'docs/prd.md', [
        ['防超报与唯一 SN 红线', /(防超报|OVER_REPORT|唯一|DUPLICATE_SN)/i],
        ['安灯异常闭环四态', /OPEN[\s\S]{0,60}ACKED[\s\S]{0,60}IN_PROGRESS[\s\S]{0,60}CLOSED/i],
      ], 220);
    },
    async () => {
      assertFileHas('mes-prd', 3, 'docs/prd.md', [
        ['SN 与批次双轨双向追溯', /(双轨追溯|序列号|批次|召回|recall)/i],
        ['20 并发防超报验收指标', /(20\s*并发|并发|100%)/i],
      ], 300);
    },
  ],

  'mes-ui-design': [
    async () => {
      assertFileHas('mes-ui-design', 1, 'docs/frontend-design.md', [
        ['浅色车间工作台与双轨追溯', /(工作台|小时产出|双轨追溯|时间轴)/i],
        ['暗色分楼层电子大屏双形态', /(大屏|楼层|暗色|100dvh|overflow)/i],
      ], 150);
    },
    async () => {
      assertFileHas('mes-ui-design', 2, 'docs/ui-states.md', [
        ['工单与安灯异常状态色板', /(PLANNED|IN_PROGRESS|OPEN|CLOSED|REWORK|SCRAP)/i],
        ['防重报锁定与幂等键', /(disabled|防重|Idempotency)/i],
      ], 140);
    },
    async () => {
      assertFileHas('mes-ui-design', 3, 'docs/ui-states.md', [
        ['零 innerHTML 安全渲染规范', /(innerHTML|textContent|XSS)/i],
        ['上游来源工单点击跳转与召回展示', /(追溯|上游|召回|409)/i],
      ], 220);
    },
  ],

  'mes-contract-er': [
    async () => {
      assertFileHas('mes-contract-er', 1, 'docs/backend-arch.md', [
        ['四层单向依赖架构', /(主数据|工单报工|质检追溯|大屏聚合|四层)/i],
        ['防超报与并发唯一 SN 约束', /(防超报|唯一|幂等|Idempotency)/i],
      ], 160);
    },
    async () => {
      assertFileHas('mes-contract-er', 2, 'docs/openapi.yaml', [
        ['OpenAPI 3.1 版本', /openapi:\s*["']?3\./i],
        ['报工、追溯与大屏接口', /\/api\/work-orders\/\{orderNo\}\/report[\s\S]*\/api\/trace[\s\S]*\/api\/board\/floors/i],
        ['正向召回与异常接口', /(\/api\/recall|\/api\/exceptions)/i],
      ], 260);
    },
    async () => {
      assertFileHas('mes-contract-er', 3, 'db/schema.sql', [
        ['核心 MES 数据表', /CREATE\s+TABLE[\s\S]*work_orders[\s\S]*production_reports[\s\S]*finished_sns[\s\S]*work_order_materials[\s\S]*andon_exceptions/i],
        ['SN 唯一约束与非负检查', /(UNIQUE|CHECK)/i],
      ], 260);
    },
  ],

  'mes-be-bootstrap': [
    async () => {
      assertFileHas('mes-be-bootstrap', 1, 'docker-compose.yml', [
        ['PostgreSQL 服务', /postgres/i],
        ['健康探针', /healthcheck/i],
      ], 100);
    },
    async () => {
      const mod = await importFresh('server/mes/master-data.mjs');
      if (!mod || typeof mod.getMasterData !== 'function') {
        fail('mes-be-bootstrap', 2, 'server/mes/master-data.mjs', '必须导出 getMasterData()');
      }
      const md = mod.getMasterData();
      if (!Array.isArray(md.floors) || md.floors.length < 2 || !Array.isArray(md.processes) || md.processes.length < 4 || !Array.isArray(md.stations) || md.stations.length < 4) {
        fail('mes-be-bootstrap', 2, 'server/mes/master-data.mjs', '主数据至少包含 2 个楼层、4 道工序与 4 个工位');
      }
    },
    async () => {
      await withServer(async (base) => {
        const h = await reqJson(base, '/api/health');
        if (h.status !== 200 || !h.data?.ok) fail('mes-be-bootstrap', 3, 'server/index.mjs', 'GET /api/health 必须返回 200 { ok: true }');
        const m = await reqJson(base, '/api/master-data');
        if (m.status !== 200 || !Array.isArray(m.data?.processes)) fail('mes-be-bootstrap', 3, 'server/index.mjs', 'GET /api/master-data 必须返回工序与工位列表');
      });
    },
  ],

  'mes-fe-bootstrap': [
    async () => {
      assertFileHas('mes-fe-bootstrap', 1, 'web/index.html', [
        ['三视图容器（工作台/追溯/大屏）', /(home|trace|screen|board)/i],
        ['脚本入口 app.js', /app\.js/i],
      ], 180);
    },
    async () => {
      assertFileHas('mes-fe-bootstrap', 2, 'web/styles.css', [
        ['浅色工作台与暗色大屏双主题样式', /(big-screen|scr|trace|grid-template-columns)/i],
        ['视口与滚动约束', /(overflow|min-height:\s*0|100dvh|100vh)/i],
      ], 180);
    },
    async () => {
      const txt = assertFileHas('mes-fe-bootstrap', 3, 'web/api-client.js', [
        ['Idempotency-Key 与核心 MES 接口', /(Idempotency-Key|\/api\/trace|\/api\/board\/floors|\/report)/i],
      ], 160);
      if (/TODO/i.test(stripComments(txt))) fail('mes-fe-bootstrap', 3, 'web/api-client.js', 'web/api-client.js 仍包含未实现的 TODO');
    },
  ],

  'mes-workorder-report': [
    async () => {
      const mod = await importFresh('server/mes/workorder-engine.mjs');
      if (!mod || typeof mod.WorkOrderEngine !== 'function') {
        fail('mes-workorder-report', 1, 'server/mes/workorder-engine.mjs', '必须导出 WorkOrderEngine 类');
      }
      const eng = new mod.WorkOrderEngine({ seedEmpty: true });
      const wo = eng.createWorkOrder({ orderNo: 'WO-T1', productName: '逆变控制板', batchNo: 'LOT-T1', floor: '2F', planQty: 5 });
      if (wo.status !== 'PLANNED') fail('mes-workorder-report', 1, 'server/mes/workorder-engine.mjs', '新建工单状态必须为 PLANNED');
      const disp = eng.dispatchWorkOrder('WO-T1', 'ST-02-01', '张工');
      if (disp.status !== 'DISPATCHED') fail('mes-workorder-report', 1, 'server/mes/workorder-engine.mjs', '派工后状态应为 DISPATCHED');
    },
    async () => {
      const mod = await importFresh('server/mes/workorder-engine.mjs');
      const eng = new mod.WorkOrderEngine({ seedEmpty: true });
      eng.createWorkOrder({ orderNo: 'WO-T2', productName: '伺服驱动模块', batchNo: 'LOT-T2', floor: '2F', planQty: 2 });
      eng.dispatchWorkOrder('WO-T2', 'ST-02-01', '张工');
      const r1 = eng.reportProduction({ orderNo: 'WO-T2', processCode: 'P04', stationCode: 'ST-02-02', operatorName: '张工', goodQty: 1, sn: 'SN-2026-0001', idempotencyKey: 'k1' });
      const r1Dup = eng.reportProduction({ orderNo: 'WO-T2', processCode: 'P04', stationCode: 'ST-02-02', operatorName: '张工', goodQty: 1, sn: 'SN-2026-0001', idempotencyKey: 'k1' });
      if (!r1Dup.idempotentReplay || eng.getWorkOrder('WO-T2').completedQty !== 1) {
        fail('mes-workorder-report', 2, 'server/mes/workorder-engine.mjs', '相同 Idempotency-Key 重放必须返回 idempotentReplay=true 且仅计 1 台');
      }
      let dupSn = false;
      try {
        eng.reportProduction({ orderNo: 'WO-T2', processCode: 'P04', stationCode: 'ST-02-02', operatorName: '张工', goodQty: 1, sn: 'SN-2026-0001', idempotencyKey: 'k2' });
      } catch (e) { dupSn = e.code === 'DUPLICATE_SN'; }
      if (!dupSn) fail('mes-workorder-report', 2, 'server/mes/workorder-engine.mjs', '重复成品 SN 必须抛 code=DUPLICATE_SN');
      if (!r1.workOrder) fail('mes-workorder-report', 2, 'server/mes/workorder-engine.mjs', '报工返回值需包含 workOrder');
    },
    async () => {
      const mod = await importFresh('server/mes/workorder-engine.mjs');
      const eng = new mod.WorkOrderEngine({ seedEmpty: true });
      eng.createWorkOrder({ orderNo: 'WO-T3', productName: '电源模块', batchNo: 'LOT-T3', floor: '3F', planQty: 2 });
      eng.dispatchWorkOrder('WO-T3', 'ST-03-01', '李工');
      eng.reportProduction({ orderNo: 'WO-T3', processCode: 'P04', stationCode: 'ST-03-01', operatorName: '李工', goodQty: 2, sn: 'SN-T3-01' });
      if (eng.getWorkOrder('WO-T3').status !== 'COMPLETED') {
        fail('mes-workorder-report', 3, 'server/mes/workorder-engine.mjs', '完成量达到 planQty 时工单必须自动转为 COMPLETED');
      }
      let overBlocked = false;
      try {
        eng.reportProduction({ orderNo: 'WO-T3', processCode: 'P04', stationCode: 'ST-03-01', operatorName: '李工', goodQty: 1, sn: 'SN-T3-02' });
      } catch (e) { overBlocked = e.code === 'OVER_REPORT_BLOCKED'; }
      if (!overBlocked) fail('mes-workorder-report', 3, 'server/mes/workorder-engine.mjs', '超过计划量报工必须抛 code=OVER_REPORT_BLOCKED');
    },
  ],

  'mes-quality-trace': [
    async () => {
      const wMod = await importFresh('server/mes/workorder-engine.mjs');
      const qMod = await importFresh('server/mes/quality-trace.mjs');
      if (!qMod || typeof qMod.QualityTraceService !== 'function') {
        fail('mes-quality-trace', 1, 'server/mes/quality-trace.mjs', '必须导出 QualityTraceService 类');
      }
      const eng = new wMod.WorkOrderEngine();
      const qt = new qMod.QualityTraceService(eng);
      const exc = qt.raiseException({ orderNo: 'WO-2026-002', floor: '3F', processCode: 'P02', excType: '焊接虚焊', qty: 2, reporter: '王工' });
      if (exc.status !== 'OPEN') fail('mes-quality-trace', 1, 'server/mes/quality-trace.mjs', '新建安灯异常状态必须为 OPEN');
      let jumpBlocked = false;
      try { qt.transitionException(exc.excNo, 'CLOSED', '班长'); } catch (e) { jumpBlocked = e.code === 'INVALID_STATE'; }
      if (!jumpBlocked) fail('mes-quality-trace', 1, 'server/mes/quality-trace.mjs', '安灯异常禁止从 OPEN 直接跳到 CLOSED');
      qt.transitionException(exc.excNo, 'ACKED', '班长');
      qt.transitionException(exc.excNo, 'IN_PROGRESS', '维修工');
      const closed = qt.transitionException(exc.excNo, 'CLOSED', '质检员');
      if (closed.status !== 'CLOSED') fail('mes-quality-trace', 1, 'server/mes/quality-trace.mjs', '异常四态闭环后状态应为 CLOSED');
    },
    async () => {
      const wMod = await importFresh('server/mes/workorder-engine.mjs');
      const qMod = await importFresh('server/mes/quality-trace.mjs');
      const eng = new wMod.WorkOrderEngine();
      const qt = new qMod.QualityTraceService(eng);
      const snTrace = qt.traceBySn('SN-MOD-2612-001');
      if (!snTrace?.workOrder || !Array.isArray(snTrace.timeline) || snTrace.timeline.length < 2 || !Array.isArray(snTrace.materials) || !snTrace.materials.length) {
        fail('mes-quality-trace', 2, 'server/mes/quality-trace.mjs', 'traceBySn 需返回工单、工序流转时间轴与上游用料清单');
      }
      const recall = qt.recallByMaterialLot('MAT-PCB-2612A');
      if (!recall || !Array.isArray(recall.affectedSns) || !recall.affectedSns.includes('SN-MOD-2612-001')) {
        fail('mes-quality-trace', 2, 'server/mes/quality-trace.mjs', 'recallByMaterialLot 必须正向召回使用该原料批次的成品 SN');
      }
    },
    async () => {
      await withServer(async (base) => {
        const home = await reqJson(base, '/api/home');
        if (home.status !== 200 || !Array.isArray(home.data?.hourly)) fail('mes-quality-trace', 3, 'server/index.mjs', 'GET /api/home 需返回车间工作台指标与小时产出');
        const tr = await reqJson(base, '/api/trace?mode=sn&keyword=SN-MOD-2612-001');
        if (tr.status !== 200 || tr.data?.workOrder?.orderNo !== 'WO-2026-002') fail('mes-quality-trace', 3, 'server/index.mjs', 'GET /api/trace?mode=sn 需返回准确谱系');
        const rc = await reqJson(base, '/api/recall?materialLot=MAT-PCB-2612A');
        if (rc.status !== 200 || !rc.data?.affectedSns?.length) fail('mes-quality-trace', 3, 'server/index.mjs', 'GET /api/recall 需返回受影响成品 SN 列表');
        const board = await reqJson(base, '/api/board/floors');
        if (board.status !== 200 || !Array.isArray(board.data?.floors) || board.data.floors.length < 2) {
          fail('mes-quality-trace', 3, 'server/index.mjs', 'GET /api/board/floors 需返回至少 2 个楼层的车间大屏数据');
        }
      });
    },
  ],

  'mes-shopfloor-app': [
    async () => {
      const src = assertFileHas('mes-shopfloor-app', 1, 'web/app.js', [
        ['车间首页小时产出与在制进度渲染', /(hourly|workOrders|renderHome)/i],
        ['安全 DOM 构建', /(createElement|textContent)/],
      ], 220);
      if (/\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\s*\()\b/.test(stripComments(src))) {
        fail('mes-shopfloor-app', 1, 'web/app.js', '检测到禁止使用的危险 XSS API（innerHTML/eval/document.write）');
      }
    },
    async () => {
      assertFileHas('mes-shopfloor-app', 2, 'web/app.js', [
        ['双轨质量追溯与上游任务跳转', /(trace|recall|sourceOrderNo|timeline)/i],
      ], 450);
    },
    async () => {
      assertFileHas('mes-shopfloor-app', 3, 'web/app.js', [
        ['暗色分楼层电子大屏与防超报压测交互', /(floors|renderBoard|Promise\.all|report)/i],
      ], 700);
    },
  ],

  'mes-concurrency-trace-eval': [
    async () => {
      assertFileHas('mes-concurrency-trace-eval', 1, 'tests/mes-concurrency-trace.test.mjs', [
        ['20 并发防超报与双轨追溯回归测试', /(Promise\.all|OVER_REPORT_BLOCKED|DUPLICATE_SN|recall)/i],
      ], 200);
      try {
        execFileSync(process.execPath, ['--test', path.join(ROOT, 'tests', 'mes-concurrency-trace.test.mjs')], {
          cwd: ROOT, stdio: 'pipe', timeout: 15000,
        });
      } catch (e) {
        fail('mes-concurrency-trace-eval', 1, 'tests/mes-concurrency-trace.test.mjs', `并发防超报与追溯测试失败：${(e.stdout || e.stderr || e.message).toString().slice(-240)}`);
      }
    },
    async () => {
      const raw = assertFileHas('mes-concurrency-trace-eval', 2, 'eval/trace-scenarios.json', [
        ['评测场景数组', /"scenarios"/],
      ], 260);
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.scenarios) || parsed.scenarios.length < 12) {
        fail('mes-concurrency-trace-eval', 2, 'eval/trace-scenarios.json', `至少需包含 12 组 MES 追溯与防超报场景，当前 ${parsed.scenarios?.length ?? 0}`);
      }
    },
    async () => {
      assertFileHas('mes-concurrency-trace-eval', 3, 'eval/run-eval.mjs', [
        ['离线评测门禁逻辑', /(trace-scenarios|recall|PASS)/i],
      ], 200);
      let stdout = '';
      try {
        stdout = execFileSync(process.execPath, [path.join(ROOT, 'eval', 'run-eval.mjs')], {
          cwd: ROOT, encoding: 'utf8', timeout: 15000,
        });
      } catch (e) {
        fail('mes-concurrency-trace-eval', 3, 'eval/run-eval.mjs', `评测门禁执行失败：${(e.stderr || e.message).toString().slice(-220)}`);
      }
      if (!/PASS|100%/.test(stdout)) fail('mes-concurrency-trace-eval', 3, 'eval/run-eval.mjs', `未达 100% 门禁：${stdout.slice(-180)}`);
    },
  ],

  'mes-docker-release': [
    async () => {
      const txt = assertFileHas('mes-docker-release', 1, 'Dockerfile', [
        ['多阶段构建', /FROM\s+\S+\s+AS\s+/i],
        ['非 root 用户', /^\s*USER\s+(?!root\b)\S+/im],
        ['健康检查 HEALTHCHECK', /HEALTHCHECK/i],
      ], 140);
      if (!/\/api\/health/.test(txt)) fail('mes-docker-release', 1, 'Dockerfile', 'HEALTHCHECK 必须探测 /api/health');
    },
    async () => {
      assertFileHas('mes-docker-release', 2, '.github/workflows/ci.yml', [
        ['并发防超报与追溯门禁', /(test:concurrency|eval:trace|mes-concurrency-trace)/i],
        ['容器构建', /docker\s+build/i],
      ], 150);
    },
    async () => {
      assertFileHas('mes-docker-release', 3, 'docs/deploy.md', [
        ['生产环境变量', /(PORT|DATABASE_URL|NODE_ENV)/i],
        ['大屏高可用与零停机回滚', /(回滚|rollback|大屏|探针)/i],
      ], 180);
    },
  ],
};

async function runModule(modName, stepFilter) {
  const steps = MODULES[modName];
  if (!steps) throw new Error(`Unknown module: ${modName}`);
  const indices = stepFilter ? [stepFilter - 1] : steps.map((_, i) => i);
  for (const idx of indices) {
    if (!steps[idx]) throw new Error(`Invalid --step=${stepFilter} for ${modName}`);
    await steps[idx]();
    console.log(`  ✅ ${modName} step ${idx + 1}/${steps.length} PASS`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--check-integrity')) { checkIntegrity(); return; }
  if (args.includes('--all')) {
    checkIntegrity();
    let totalSteps = 0;
    for (const m of Object.keys(MODULES)) {
      console.log(`▶ Verifying ${m}…`);
      await runModule(m, null);
      totalSteps += MODULES[m].length;
    }
    console.log(`\n🎉 ALL ${Object.keys(MODULES).length} MODULES (${totalSteps} STEPS) PASSED!`);
    return;
  }
  const modName = args.find((a) => !a.startsWith('--'));
  const stepArg = args.find((a) => a.startsWith('--step='));
  const stackArg = args.find((a) => a.startsWith('--stack='));
  const stepFilter = stepArg ? Number(stepArg.split('=')[1]) : null;
  const stack = stackArg ? stackArg.split('=')[1] : 'ts';
  if (!modName) {
    console.error('Usage: node checks/verify.mjs <module-id> [--step=k] | --all | --check-integrity');
    process.exit(1);
  }
  try {
    await runModule(modName, stepFilter);
    console.log(`✅ [${modName}]${stepFilter ? ` --step=${stepFilter}` : ''} PASS`);
  } catch (err) {
    emitFailure(err, modName, stack);
    process.exit(1);
  }
}

main().catch((err) => { console.error(`❌ ${err.message}`); process.exit(1); });
