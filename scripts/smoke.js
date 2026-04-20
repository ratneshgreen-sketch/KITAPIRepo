// Quick smoke test against a running API instance.
// Usage:
//   node scripts/smoke.js                              # tests http://localhost:8080
//   node scripts/smoke.js https://kit-api.onrender.com

const base = process.argv[2] || 'http://localhost:8080';

async function call(path, body) {
  const opts = body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { method: 'GET' };
  try {
    const r = await fetch(base + path, opts);
    const text = await r.text();
    console.log(`${r.status}  ${path}  →  ${text.slice(0, 200)}`);
    return r.ok;
  } catch (e) {
    console.error(`ERR    ${path}  →  ${e.message}`);
    return false;
  }
}

(async () => {
  let pass = 0, fail = 0;
  const ok = (b) => b ? pass++ : fail++;

  ok(await call('/healthz'));
  ok(await call('/api/inquiries', {
    topic: 'Smoke test',
    name: 'Smoke Bot',
    email: 'smoke@example.com',
    message: 'Smoke test message — please ignore.',
    consent: true
  }));
  ok(await call('/api/applications', {
    role: 'D365 Functional Consultant',
    name: 'Smoke Bot',
    email: 'smoke@example.com',
    experience_yrs: 3,
    skills: 'PL-200, MB-210, D365 Sales',
    consent: true
  }));

  console.log(`\nResults:  ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
