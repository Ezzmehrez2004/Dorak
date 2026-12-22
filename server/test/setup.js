// Loaded before every test file: use the test database and quiet logs.
process.env.NODE_ENV = "test";
// Archived on the site; their tests keep them working for later.
Object.assign((await import("../../shared/rules.js")).FEATURES, { priority: true, push: true, autoMoveBack: true });
// Enables POST /api/demo/reset for its tests (never set this on a real site).
process.env.JWT_SECRET ||= "for-the-tests-only-0123456789abcdefghij";
process.env.ADMIN_TOKEN = "test-only-admin-token-0123456789abcdefghij";
process.env.DEMO_RESET_TOKEN = "test-only-demo-reset-token-0123456789abcdef";
