// Vercel serverless entry. The Nest application is compiled to dist/ by
// `npm run vercel-build`, and serverless.js wraps it as a single handler.
module.exports = require('../dist/src/serverless').default;
