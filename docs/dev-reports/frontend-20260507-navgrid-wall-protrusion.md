# 前端开发报告 - 2026-05-07

## 完成的任务
1. **去掉 NavGrid 四条边中间突出的不可通行部分**
   - 修改文件：
     - `web/src/scene/obstacles.ts`（Obstacle 接口新增 `wall?: boolean` 字段，三面墙壁加上 `wall: true` 标志）
     - `web/src/scene/pathfinding.ts`（`buildNavGrid` 中跳过 `wall: true` 的障碍物）
   - 实现内容：NavGrid 的四条边（上/下/左/右）存在不对称的不可通行区域——左右边缘因墙壁碰撞体膨胀而比上下边缘厚 4 倍（4 列 vs 1 行）。通过给墙壁碰撞体添加 `wall: true` 标志，在 buildNavGrid 中跳过它们（边界检查已覆盖边缘阻挡），消除突出。碰撞功能不受影响（resolveCollision 仍使用完整 OBSTACLES 列表）。
   - 验证方式：用 Node.js 计算修复后的 NavGrid 边缘模式，确认左右边缘从 4 列缩减到 1 列（仅边界检查），与上下边缘一致。`npx vite build` 构建成功。

## 根因分析
- 左/右墙壁碰撞体 `hw=0.3`，膨胀后 `hw=0.55`（+AGENT_RADIUS），从 `x=+-6.45` 向内延伸
- NavGrid 边界检查在 `x=+-7.25` 处已阻挡，墙壁额外多阻挡了 3 列（0.8m）
- 后墙碰撞体（`z=-5.2`）完全在 NavGrid 外，对网格无影响
- 前边（+Z）无墙壁，仅靠边界检查

## 修改要点
- `Obstacle` 接口新增可选字段 `wall?: boolean`
- 三面墙壁障碍物标记 `wall: true`
- `buildNavGrid` 循环中 `if ((obs as any).wall) continue` 跳过墙壁
- 不影响 `resolveCollision`、`isColliding` 等碰撞检测功能

## 待验证
- 在浏览器中按 D 键打开 NavGrid 调试视图，确认四条边缘不再有突出
- Agent 正常寻路和碰撞不受影响
