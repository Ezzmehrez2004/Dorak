// Loaded before every test file: use the test database and quiet logs.
process.env.NODE_ENV = "test";
// Enables POST /api/demo/reset for its tests (never set this on a real site).
process.env.DEMO_RESET_TOKEN = "test-only-demo-reset-token-0123456789abcdef";
