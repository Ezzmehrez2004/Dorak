// Loaded before every test file: use the test database and quiet logs.
process.env.NODE_ENV = "test";
// Priority is archived on the site; its tests keep it working for later.
(await import("../../shared/rules.js")).FEATURES.priority = true;
// Enables POST /api/demo/reset for its tests (never set this on a real site).
process.env.DEMO_RESET_TOKEN = "test-only-demo-reset-token-0123456789abcdef";
