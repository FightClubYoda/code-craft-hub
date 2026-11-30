// Run with `npm test`. Uses Node's built-in test runner, so no extra packages.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Point the app at a throwaway file so tests never touch your real data.
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codecrafthub-'));
process.env.DATA_FILE = path.join(tempDir, 'data', 'courses.json');
const { app } = require('./server');

test('courses API', async t => {
   const server = app.listen(0); // port 0 = pick any free port
   t.after(() => {
      server.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
   });
   const baseUrl = `http://localhost:${server.address().port}/api/courses`;
   const send = (method, url, body) =>
      fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
   const valid = { name: ' Node basics ', description: 'Learn Express', target_date: '2026-12-31', status: 'Not Started' };

   // The data file and folder are created automatically.
   assert.deepEqual(await (await fetch(baseUrl)).json(), []);
   assert.ok(fs.existsSync(process.env.DATA_FILE));

   // Missing required fields are all listed.
   const missing = await send('POST', baseUrl, { name: 'X' });
   assert.equal(missing.status, 400);
   assert.equal((await missing.json()).error, 'Missing required fields: description, target_date, status');

   // Invalid date and invalid status.
   assert.equal((await send('POST', baseUrl, { ...valid, target_date: '2026-02-30' })).status, 400);
   const badStatus = await send('POST', baseUrl, { ...valid, status: 'Done' });
   assert.equal(badStatus.status, 400);
   assert.match((await badStatus.json()).error, /^status must be one of/);

   // Create.
   const created = await send('POST', baseUrl, valid);
   assert.equal(created.status, 201);
   const course = await created.json();
   assert.match(course.id, /^[0-9a-f-]{36}$/);
   assert.equal(course.name, 'Node basics');
   assert.ok(!Number.isNaN(Date.parse(course.created_at)));

   // Partial update changes only the fields sent and keeps id and created_at.
   const courseUrl = `${baseUrl}/${course.id}`;
   const updated = await (await send('PUT', courseUrl, { status: 'Completed', id: 'ignored' })).json();
   assert.deepEqual(updated, { ...course, status: 'Completed' });

   // Partial updates are still validated, and an empty update is rejected.
   assert.equal((await send('PUT', courseUrl, { status: 'Done' })).status, 400);
   assert.equal((await send('PUT', courseUrl, { name: '  ' })).status, 400);
   assert.equal((await send('PUT', courseUrl, {})).status, 400);
   assert.equal((await (await fetch(courseUrl)).json()).status, 'Completed');

   // Stats count every status, including zeros.
   await send('POST', baseUrl, { ...valid, status: 'In Progress' });
   assert.deepEqual(await (await fetch(`${baseUrl}/stats`)).json(), {
      total: 2,
      by_status: { 'Not Started': 0, 'In Progress': 1, Completed: 1 }
   });

   // Delete, then the course is gone.
   assert.equal((await fetch(`${baseUrl}/${course.id}`, { method: 'DELETE' })).status, 204);
   assert.equal((await fetch(`${baseUrl}/${course.id}`)).status, 404);
   assert.equal((await send('PUT', `${baseUrl}/${course.id}`, valid)).status, 404);

   // Malformed JSON body.
   const badJson = await fetch(baseUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
   assert.equal(badJson.status, 400);

   // A corrupt data file gives a clear 500, and no temp file is left behind.
   fs.writeFileSync(process.env.DATA_FILE, 'not json');
   const corrupt = await fetch(baseUrl);
   assert.equal(corrupt.status, 500);
   assert.match((await corrupt.json()).error, /not valid JSON/);
   assert.ok(!fs.existsSync(`${process.env.DATA_FILE}.tmp`));
});
