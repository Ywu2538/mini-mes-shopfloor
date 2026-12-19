# MES 后端四层单向依赖分层架构

```text
HTTP 入口与幂等解析层 (server/index.mjs)
        │  解析 Idempotency-Key 与查询参数，输出标准 JSON/错误码
        ▼
质检安灯、双轨追溯与大屏聚合层 (server/mes/quality-trace.mjs)
        │  首检分流、安灯四态闭环、SN/批次/工单追溯、原料正向召回、楼层大屏聚合
        ▼
工单派工与扫码报工防超报引擎 (server/mes/workorder-engine.mjs)
        │  PLANNED->DISPATCHED->IN_PROGRESS->COMPLETED、防超报(409)、唯一SN(409)、Idempotency-Key
        ▼
车间主数据与持久化层 (server/mes/master-data.mjs + PostgreSQL 17 db/schema.sql)
```

## 并发一致性与唯一性保障
- 扫码报工校验 `completedQty + goodQty <= planQty` 并对 `finished_sns.sn` 施加全局 `UNIQUE` 约束，配合 `Idempotency-Key` 唯一索引确保 20 并发下零超报、零重码。
