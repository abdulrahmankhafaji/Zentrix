// Vercel entry point.
//
// The compiled Nest application is loaded with a dynamic import() rather than
// require(): NestJS 12 is published as ESM-only, and require() of an ES module
// throws ERR_REQUIRE_ESM on Node versions without require(esm) support. import()
// works on every supported runtime and loads our CommonJS build correctly.
//
// A failure to boot is returned as JSON instead of dying into Vercel's generic
// 500, so the reason is visible without opening the function logs.
let cached = null;

async function load() {
  if (!cached) cached = import('../dist/src/serverless.js').then((m) => m.default || m);
  return cached;
}

module.exports = async function handler(req, res) {
  try {
    const app = await load();
    return await app(req, res);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        error: 'The API failed to start',
        message: String((err && err.message) || err),
        code: (err && err.code) || null,
      }),
    );
  }
};
