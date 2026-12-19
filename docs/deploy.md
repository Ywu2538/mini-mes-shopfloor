# MiniMES Shopfloor 产线部署、大屏高可用与零停机回滚手册

## 1. 生产环境变量
- `NODE_ENV=production`
- `PORT=3000`
- `DATABASE_URL=postgresql://mes:<strong-password>@postgres:5432/mini_mes`

## 2. 车间电子大屏高可用与探针策略
- 电视墙大屏按 30 秒轮询 `GET /api/board/floors`，接口具备短缓存与探针保护；部署时须验证 `/api/health` 返回 `200`。

## 3. 产线零停机发布与回滚（Rollback）
- 车间两班倒期间避免在早晚交接班高峰发布；若新镜像异常，立即按稳定 Tag 回滚容器（`docker compose up -d --no-deps mes-api`），因报工与追溯表采用向前兼容结构，无需破坏性降级数据库。
