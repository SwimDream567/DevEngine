# Agent 卡住问题修复计划

## 根因总结
6 个相互关联的故障点导致 agent 在"隐形位置"原地踏步。

## 修复清单

### P0-1: Exit Points 移到 NavGrid 安全区
- **文件**: `behavior.ts:141-151`
- **问题**: 所有 7 个 exit point 在 NavGrid 膨胀区内（z ≈ -1 ~ -3），nearestWalkable() 静默偏移到意外位置
- **修复**: 将所有 exit point 移到 z ≥ 0（集群北侧开阔区），确保在 NavGrid 中完全可通行

### P0-2: 随机绕行点碰撞验证
- **文件**: `OfficeScene.ts:1196-1209`
- **问题**: 两个垂直绕行方向都不可走时，随机抖动点未做 isColliding 检查
- **修复**: 加 isColliding 验证，失败时扩大搜索半径或回退到场景开阔区中心

### P1-1: 动态障碍物标记 3×3 格子
- **文件**: `pathfinding.ts:271-278`
- **问题**: 只标记 agent 中心 1 个格子（0.25m），但 agent 直径 0.36m
- **修复**: 标记中心 + 周围 8 个邻居格子

### P1-2: yield 死锁修复
- **文件**: `obstacles.ts:846-847`
- **问题**: 双方 yieldCount >= 3 时都 +3 优先级，谁都不让路
- **修复**: 用 key 字典序做确定性打破对称

### P2: 全局卡住超时
- **文件**: `OfficeScene.ts` checkStuck / walking mode
- **问题**: 没有"总卡住时间"上限，agent 可能永远循环卡住→逃离→再卡住
- **修复**: 加 totalStuckTime 计时器，超过 10s 直接 teleport 到最近 walkable 格子
