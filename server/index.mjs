import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getMasterData } from './mes/master-data.mjs';
import { WorkOrderEngine } from './mes/workorder-engine.mjs';
import { QualityTraceService } from './mes/quality-trace.mjs';

const WEB_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
};

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createApp({ engine, qualityTrace } = {}) {
  const eng = engine ?? new WorkOrderEngine();
  const qt = qualityTrace ?? new QualityTraceService(eng);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = url.pathname;
      const method = req.method || 'GET';

      if (pathname === '/api/health' && method === 'GET') {
        return sendJson(res, 200, { ok: true, service: 'mini-mes-shopfloor', version: '1.0.0' });
      }
      if (pathname === '/api/master-data' && method === 'GET') {
        return sendJson(res, 200, getMasterData());
      }
      if (pathname === '/api/home' && method === 'GET') {
        const orders = eng.listWorkOrders();
        const exceptions = qt.listExceptions();
        const todayQty = orders.reduce((s, w) => s + w.completedQty, 0);
        const planQty = orders.reduce((s, w) => s + w.planQty, 0);
        return sendJson(res, 200, {
          shift: '早班 08:00–20:00',
          todayQty,
          planQty,
          rate: planQty ? Math.round((todayQty / planQty) * 100) : 0,
          openExceptionCount: exceptions.filter((e) => e.status !== 'CLOSED').length,
          workOrders: orders,
          hourly: eng.getHourlyOutput(),
          exceptions,
        });
      }
      if (pathname === '/api/board/floors' && method === 'GET') {
        return sendJson(res, 200, { floors: qt.getFloorBoard(), updatedAt: new Date().toISOString() });
      }
      if (pathname === '/api/work-orders' && method === 'GET') {
        return sendJson(res, 200, { workOrders: eng.listWorkOrders() });
      }
      if (pathname === '/api/work-orders' && method === 'POST') {
        return sendJson(res, 201, { workOrder: eng.createWorkOrder(await readBody(req)) });
      }
      const woMatch = pathname.match(/^\/api\/work-orders\/([^/]+)\/(dispatch|report)$/);
      if (woMatch && method === 'POST') {
        const orderNo = decodeURIComponent(woMatch[1]);
        const action = woMatch[2];
        const body = await readBody(req);
        if (action === 'dispatch') {
          return sendJson(res, 200, { workOrder: eng.dispatchWorkOrder(orderNo, body.stationCode, body.operatorName) });
        }
        const idemKey = String(req.headers['idempotency-key'] || body.idempotencyKey || '');
        return sendJson(res, 200, eng.reportProduction({ ...body, orderNo, idempotencyKey: idemKey }));
      }
      if (pathname === '/api/inspections' && method === 'POST') {
        return sendJson(res, 201, { inspection: qt.recordInspection(await readBody(req)) });
      }
      if (pathname === '/api/exceptions' && method === 'GET') {
        return sendJson(res, 200, { exceptions: qt.listExceptions() });
      }
      if (pathname === '/api/exceptions' && method === 'POST') {
        return sendJson(res, 201, { exception: qt.raiseException(await readBody(req)) });
      }
      const excMatch = pathname.match(/^\/api\/exceptions\/([^/]+)\/status$/);
      if (excMatch && method === 'POST') {
        const body = await readBody(req);
        return sendJson(res, 200, { exception: qt.transitionException(decodeURIComponent(excMatch[1]), body.status, body.handler) });
      }
      if (pathname === '/api/trace' && method === 'GET') {
        const mode = url.searchParams.get('mode') || 'sn';
        const keyword = url.searchParams.get('keyword') || '';
        const data = mode === 'lot' ? qt.traceByLot(keyword) : mode === 'wo' ? qt.traceByWorkOrder(keyword) : qt.traceBySn(keyword);
        return sendJson(res, 200, data);
      }
      if (pathname === '/api/recall' && method === 'GET') {
        const materialLot = url.searchParams.get('materialLot') || '';
        return sendJson(res, 200, qt.recallByMaterialLot(materialLot));
      }
      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { code: 'NOT_FOUND', error: `未找到接口：${method} ${pathname}` });
      }

      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const full = path.resolve(WEB_DIR, rel);
      if (!full.startsWith(WEB_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(full)] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    } catch (e) {
      sendJson(res, e.status || 500, { code: e.code || 'INTERNAL_ERROR', error: e.message || '服务端异常' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, '127.0.0.1', () => {
    console.log(`🏭 MiniMES Shopfloor listening on http://127.0.0.1:${port}`);
  });
}
