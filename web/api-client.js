export function createMesClient() {
  async function request(url, { method = 'GET', body, idempotencyKey } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.code = data.code || 'HTTP_ERROR';
      throw err;
    }
    return data;
  }

  return {
    getHome: () => request('/api/home'),
    getFloorBoard: () => request('/api/board/floors'),
    reportProduction: (orderNo, payload, key) =>
      request(`/api/work-orders/${encodeURIComponent(orderNo)}/report`, {
        method: 'POST',
        body: payload,
        idempotencyKey: key || `rep-${orderNo}-${Date.now()}`,
      }),
    transitionException: (excNo, status, handler) =>
      request(`/api/exceptions/${encodeURIComponent(excNo)}/status`, {
        method: 'POST',
        body: { status, handler },
      }),
    trace: (mode, keyword) =>
      request(`/api/trace?mode=${encodeURIComponent(mode)}&keyword=${encodeURIComponent(keyword)}`),
    recall: (materialLot) =>
      request(`/api/recall?materialLot=${encodeURIComponent(materialLot)}`),
  };
}
