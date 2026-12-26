// check:hub 包装：未显式提供 HUB_BASE 时默认连集成中心线上平台，保证云端部署脚本直接跑也能拿到平台 meta
process.env.HUB_BASE = process.env.HUB_BASE || 'http://8.136.125.31:3100';
await import('../contracts/check-hub.mjs');
