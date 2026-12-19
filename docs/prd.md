# MiniMES Shopfloor — 车间制造执行系统 PRD

## 1. 车间核心实体与工单状态机
- **楼层与产线**：`2F`（二楼 · 主生产区）、`3F`（三楼 · 焊接装配区）
- **标准工序**：`P01`（贴片组装）→ `P02`（波峰焊接）→ `P03`（老化测试）→ `P04`（终检包装）
- **工位终端（Station）**：绑定楼层、班组与工序（如 `ST-02-01`、`ST-02-02`、`ST-03-01`、`ST-03-02`）
- **工单状态机（workOrder）**：
  ```text
  PLANNED ──(dispatch)──▶ DISPATCHED ──(report)──▶ IN_PROGRESS ──(qty==plan)──▶ COMPLETED
  ```

## 2. 防超报、唯一成品 SN 与安灯异常闭环红线
- **严禁超计划报工**：当 `completedQty + goodQty > planQty` 时原子拒绝，返回 `409 OVER_REPORT_BLOCKED`。
- **成品序列号 SN 全局唯一**：重复上报相同 `sn` 必须返回 `409 DUPLICATE_SN`；相同 `Idempotency-Key` 弱网重试返回原结果不重复计数。
- **质检与不良分流**：支持 `PASS`（合格流转）与 `FAIL`（分流 `REWORK` 返工或 `SCRAP` 报废）。
- **安灯异常四态闭环**：`OPEN → ACKED → IN_PROGRESS → CLOSED`，禁止越级关闭（抛 `409 INVALID_STATE`）。

## 3. SN / 批次双轨双向追溯与并发验收指标
- **双轨追溯**：既支持按「成品序列号 SN / 批次号 / 工单号」查工序流转时间轴、质检结论与上游用料来源工单，也支持按问题原料批次号（`recall`）1 秒正向召回全部受影响成品 SN。
- **量化验收门禁**：`20 并发` 抢报剩余计划量 8 台，严格 8 成功 / 12 拦截（`OVER_REPORT_BLOCKED`）；重复 SN 拦截率 100%；12 组追溯与安灯场景通过率 100%。
