// Development check only. Run with Node and Playwright's Chromium.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawn, execFileSync } = require('node:child_process');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { once } = require('node:events');

async function check() {
  const browser = await chromium.launch();
  const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pocket-lab-'));
  const opts = {
    cwd: __dirname,
    env: {
      ...process.env,
      POCKET_LAB_LOG: path.join(temp, 'log.jsonl'),
      POCKET_LAB_RUN: path.join(temp, 'jobs'),
    },
  };
  const cli = (...args) => execFileSync('python3', ['lab.py', ...args], opts);
  const server = spawn('python3', ['lab.py', 'serve', '--rooms', '--port', '0'], opts);
  try {
    const [stdout] = await once(server.stdout, 'data');
    const url = stdout.toString().trim().replace('?rooms', '?live');
    const page = await browser.newPage({ viewport: { width: 424, height: 478 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (!['file:', 'data:'].includes(u.protocol) && u.hostname !== '127.0.0.1') errors.push(req.url());
    });
    const text = (sel) => page.locator(sel).textContent();
    const click = (sel) => page.locator(sel).click();
    const waitFor = (msg) => page.locator('#message').filter({ hasText: msg }).waitFor();
    await page.goto(url + '&compact');
    await waitFor('Waiting');
    cli('goal', 'Compare samples');
    cli('miso', 'assign', 'Check the tables', '--to', 'pip');
    cli('pip', 'search', 'Reading tables.', '--why', 'Look for missing values.');
    await waitFor('Look for missing values.');
    await click('#play');
    const finding = 'Literal </script><script>window.injected=true</script> ✓';
    cli('pip', 'finding', finding);
    await page.waitForFunction(() => document.querySelector('#progress').max === '3');
    assert.equal(await text('#who'), 'Pip');
    assert.equal(await text('#count'), '0');
    await click('#play');
    await waitFor(finding);
    assert.equal(await text('#count'), '1');
    await click('#boardButton');
    assert.match(await text('#detail'), /Compare samples/);
    await click('#close');
    await click('#history');
    assert.match(await text('#detail'), /Miso · To Pip/);
    await click('#close');
    cli('miso', 'done', 'Finished checking.');
    const saved = path.join(temp, 'recording.html');
    fs.writeFileSync(saved, cli('export'));
    cli('goal', 'New run');
    await waitFor('New run');
    assert.equal(await text('#count'), '0');
    console.log('CLI, live updates, pause, history, board and reset passed');
    await page.goto(pathToFileURL(saved).href);
    await waitFor('Compare samples');
    await page.locator('#progress').press('End');
    await waitFor('Finished checking.');
    assert.equal(await text('#findings'), finding);
    assert.equal(await page.evaluate(() => window.injected), undefined);
    await click('#play');
    await waitFor('Compare samples');
    console.log('Offline export, content escaping and replay passed');
    await page.goto(pathToFileURL(path.join(__dirname, 'index.html')).href + '?compact');
    // Check the actual ink of every robot over multiple animation cycles,
    // including the widest props, then exhaust the small seating problem.
    const robotChecks = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 96;
      canvas.height = 96;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const states = Object.keys(actions);
      for (const [kind, [name]] of robots.entries()) {
        for (const state of states) {
          ctx.clearRect(0, 0, 96, 96);
          const poses = new Set();
          for (let step = 0; step < 40; step++) {
            ctx.clearRect(0, 0, 96, 96);
            drawRobot(ctx, kind, 48, 68, step / 10, state);
            const pixels = ctx.getImageData(0, 0, 96, 96).data;
            let hash = 0;
            for (let i = 3; i < pixels.length; i += 4) {
              if (!pixels[i]) continue;
              const x = ((i >> 2) % 96) - 48;
              if (Math.abs(x) > 27) throw Error(name + ' reaches outside the station during ' + state);
              hash = Math.imul(hash ^ i ^ pixels[i - 1], 31);
            }
            poses.add(hash);
          }
          if (poses.size < 2) throw Error(name + ' is frozen during ' + state);
        }
      }
      let n = 0;
      for (const a of states)
        for (const b of states)
          for (const c of states) {
            const team = new Map([
              ['miso', a],
              ['pip', b],
              ['moss', c],
            ]);
            const spots = [...workSpots(team).values()].sort((a, b) => a[0] - b[0]);
            if (
              spots.length !== 3 ||
              spots.some(
                ([x, y], i) => x < 28 || x > 292 || y < 60 || y > 160 || (i && x - spots[i - 1][0] < 56),
              )
            )
              throw Error('Station conflict: ' + [a, b, c]);
            n++;
          }
      const places = ['search', 'test', 'think', 'write'].map((s) =>
        workSpots(new Map([['pip', s]])).get('pip'),
      );
      if (places[0][0] >= 100 || places[1][0] <= 220 || places[2][1] >= places[3][1])
        throw Error('Station mismatch');
      return { n, models: robots.length };
    });
    assert.equal(robotChecks.models, 5);
    console.log(robotChecks.n + ' combinations clear, all five robots animated');
    const jobs = ['itp', 'regen', 'time', 'synergy', 'pqasd'];
    const snapshot = Object.fromEntries(
      jobs.map((id, i) => [
        id,
        {
          phase: i ? 'running' : 'paused',
          log:
            '2026-12-12T10:00:00+01:00 10 tool events in this turn\n2026-12-12T10:01:00+01:00 I found ' +
            id +
            ' data.',
        },
      ]),
    );
    await page.evaluate((data) => window.loadRooms(data), snapshot);
    assert.equal(await page.locator('.tile').count(), 6);
    assert.equal(await page.locator('.tile.active').count(), 4);
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
    const identities = new Set();
    for (const [i, id] of jobs.entries()) {
      await page.locator('.tile').nth(i).click();
      await waitFor('I found ' + id + ' data.');
      assert.equal(await page.locator('.pet:visible').count(), 1);
      assert.equal(await text('#mode'), i ? 'running' : 'paused');
      identities.add(await text('.pet:visible'));
      await click('#allRooms');
    }
    assert.equal(identities.size, 5);
    await page.locator('.tile').last().click();
    assert.equal(await page.locator('.pet:visible').count(), 3);
    await click('#speed');
    assert.equal(await text('#speed'), '2×');
    await page.locator('#progress').press('End');
    assert.equal(await text('#mode'), 'Demo complete');
    await click('#play');
    assert.equal(await text('#count'), '0');
    // The exported feed must never include raw supervisor records. Open it
    // through two browser sessions, then pause one and interrupt the other.
    const host = new URL(url).origin;
    const run = path.join(temp, 'jobs');
    const job = path.join(run, 'itp');
    fs.mkdirSync(job, { recursive: true });
    const stamp = new Date().toISOString();
    fs.writeFileSync(
      path.join(job, 'status.json'),
      JSON.stringify({ phase: 'running', heartbeat: stamp, pid: 9876 }),
    );
    const progress = path.join(job, 'events.log');
    fs.writeFileSync(
      progress,
      stamp + ' thread private-thread\n' + stamp + ' I found [three rows](https://example.org/private).\n',
    );
    const data = await (await fetch(host + '/feed')).json();
    assert.equal(data.rooms.itp.phase, 'running');
    assert.equal(data.rooms.itp.log, stamp + ' I found three rows.');
    const mirror = await browser.newPage({ viewport: { width: 390, height: 844 } });
    mirror.setDefaultTimeout(7500);
    await Promise.all([page.goto(host + '/?rooms'), mirror.goto(host + '/?rooms')]);
    await Promise.all([page.locator('.tile').first().click(), mirror.locator('.tile').first().click()]);
    await waitFor('I found three rows.');
    await click('#play');
    let interrupt = true;
    await mirror.route('**/feed', (route) => (interrupt ? route.abort() : route.continue()));
    await mirror.locator('#connection').filter({ hasText: 'Reconnecting' }).waitFor();
    fs.appendFileSync(progress, stamp + ' I am writing the results.\n');
    interrupt = false;
    await mirror.locator('#message').filter({ hasText: 'writing the results' }).waitFor();
    assert.equal(await mirror.locator('#connection').isHidden(), true);
    await page.waitForFunction(() => document.querySelector('#progress').max === '2');
    assert.equal(await text('#message'), 'I found three rows.');
    await click('#play');
    await waitFor('writing the results');
    fs.writeFileSync(
      path.join(job, 'status.json'),
      JSON.stringify({ phase: 'running', heartbeat: '2001-01-01T12:00:00Z' }),
    );
    await page.locator('#mode').filter({ hasText: 'offline' }).waitFor();
    await mirror.close();
    console.log('Read-only multi-room feed, separate viewers, reconnect and stale heartbeat passed');
    assert.deepEqual(errors, []);
    console.log('Mosaic, room switching, phase indicators and demo controls passed');
  } finally {
    server.kill();
    await browser.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
