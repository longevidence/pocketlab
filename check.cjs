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
    const waitFor = (msg) => page.locator('#message').filter({ hasText: msg }).waitFor({ state: 'attached' });
    await page.goto(url + '&compact');
    await waitFor('Waiting');
    assert.equal(await page.locator('#scene').count(), 1, 'Stick robots should be the default');
    await click('#menuButton');
    assert.equal(await page.locator('[data-theme]').count(), 0);
    await click('#close');
    await page.reload();
    await waitFor('Waiting');
    assert.equal(await page.locator('#scene').getAttribute('width'), '960', 'Keep the doodle renderer');
    cli('goal', 'Compare samples');
    cli('miso', 'assign', 'Check the tables', '--to', 'pip');
    cli('pip', 'search', 'Reading tables.', '--why', 'Look for missing values.');
    await waitFor('Look for missing values.');
    await click('#play');
    const finding = 'Literal </script><script>window.injected=true</script> ✓';
    cli('pip', 'finding', finding);
    await page.waitForFunction(() => document.querySelector('#progress').max === '3');
    assert.equal(await text('#who'), 'Assistant 1');
    assert.equal(await text('#count'), '0');
    await click('#play');
    await waitFor(finding);
    assert.equal(await text('#count'), '1');
    assert.equal(await page.locator('.update:visible').count(), 3, 'List every update beside the scene');
    assert.match(await text('.update.current'), /Posting a finding/);
    // Clicking an update opens it in place. Only the player moves the story.
    await page.locator('.update').last().click();
    assert.equal(await page.locator('.update.open').count(), 1);
    assert.match(await text('.update.current'), /Posting a finding/);
    assert.equal(await page.locator('.update.later').count(), 0);
    assert.match(await text('#bubble'), /✓/, 'The robot says the current line');
    await click('#menuButton');
    await click('#boardButton');
    assert.match(await text('#detail'), /Compare samples/);
    await click('#close');
    await click('#menuButton');
    await click('#logButton');
    assert.match(await text('#detail'), /Researcher · To Assistant 1/);
    await click('#close');
    cli('miso', 'test', 'Cell preview.', '--model', 'CellGemma');
    cli('pip', 'test', 'Folding preview.', '--model', 'AlphaFold');
    cli('moss', 'test', 'Sequence preview.', '--model', 'Evo 2');
    await waitFor('Sequence preview.');
    const modelNames = ['CellGemma', 'AlphaFold', 'Evo 2'];
    assert.deepEqual(await page.locator('.pet small').allTextContents(), modelNames);
    const feed = await (await fetch(new URL('/feed', url))).json();
    assert.deepEqual(
      feed.events.slice(-3).map((e) => e.model),
      modelNames,
    );
    await click('#play');
    const before = await text('#step');
    await click('#menuButton');
    await click('#previewButton');
    assert.equal(await page.locator('.modelPreview canvas').count(), 3);
    await click('#back');
    await click('#connect');
    assert.match(await text('#prompt'), /--model/);
    await click('#back');
    await click('#logButton');
    assert.match(await text('#detail'), /Sequence preview/);
    await click('#close');
    assert.equal(await text('#step'), before);
    assert.equal(await text('#mode'), 'Paused');
    await page.reload();
    await waitFor('Sequence preview.');
    assert.equal(await page.locator('#scene').getAttribute('width'), '960');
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
    await click('#prev');
    await waitFor('Sequence preview.');
    await click('#menuButton');
    await click('#close');
    assert.deepEqual(await page.locator('.pet small').allTextContents(), modelNames);
    assert.equal(await text('#doing'), 'Evo 2 · DNA analysis');
    await click('#next');
    await click('#play');
    await waitFor('Compare samples');
    await click('#closeRoom');
    await click('#menuButton');
    await click('#reopenRooms');
    await click('[aria-label="Reopen Recording"]');
    await waitFor('Compare samples');
    console.log('Offline export, content escaping, closing and replay passed');
    await page.goto(pathToFileURL(path.join(__dirname, 'index.html')).href + '?compact');
    // Check the actual ink of every robot over multiple animation cycles,
    // including the widest props, then exhaust the small seating problem.
    const robotChecks = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 96;
      canvas.height = 96;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const states = Object.keys(actions);
      const drawActor = drawSketchRobot;
        for (const [kind, [name]] of robots.entries()) {
          for (const state of states) {
            ctx.clearRect(0, 0, 96, 96);
            const poses = new Set();
            for (let step = 0; step < 40; step++) {
              ctx.clearRect(0, 0, 96, 96);
              drawActor(ctx, kind, 48, 68, step / 10, state);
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
    const cues = await page.evaluate(() => {
      const cue = (text) => activity(roomEvents('itp', '2026-01-02T03:04:05Z ' + text).at(-1)).action;
      return [
        cue('Running CellGemma now.'),
        cue('Running folding predictions.'),
        cue('Using ESMFold.'),
        cue('Running Evo 2.'),
        cue('Reading about AlphaFold.'),
        cue('I found a CellGemma paper.'),
        activity({ action: 'test', model: 'Other', text: 'Comparing with CellGemma.' }).action,
      ];
    });
    assert.deepEqual(cues, ['cell', 'fold', 'fold', 'sequence', 'search', 'finding', 'test']);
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
    assert(await page.locator('.tile span').first().isVisible(), 'Show update text on tiles');
    console.log('Doodles, model labels, supervisor cues, CLI metadata and mosaic rendering passed');
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
    await click('[aria-label="Close Demo"]');
    assert.equal(await page.locator('.tile').count(), 5);
    await page.reload();
    await page.evaluate((data) => window.loadRooms(data), snapshot);
    assert.equal(await page.locator('.tile').count(), 5);
    await page.locator('.tile').first().click();
    await click('#closeRoom');
    const changed = {
      ...snapshot.itp,
      phase: 'running',
      log: '2026-01-02T03:04:05Z Reading updates while closed.',
    };
    await page.evaluate((itp) => window.loadRooms({ itp }), changed);
    assert.equal(await page.locator('.tile').count(), 4);
    await click('#menuButton');
    await click('#reopenRooms');
    await click('[aria-label="Reopen NIA ITP"]');
    await page.locator('.tile').first().click();
    await waitFor('Reading updates while closed.');
    await click('#allRooms');
    for (let i = 0; i < 4; i++) await page.locator('.roomCard .closeRoom').first().click();
    assert(await page.locator('#mosaic').isHidden(), 'Open the last room directly');
    assert.equal(await text('#roomTitle'), 'BioASQ PQASD');
    await click('#closeRoom');
    assert(await page.locator('#noRooms').isVisible());
    await click('#restoreRooms');
    await click('[aria-label="Reopen Demo"]');
    assert.equal(await text('#roomTitle'), 'Demo');
    for (const id of jobs) {
      await click('#menuButton');
      await click('#reopenRooms');
      await page.locator('.restoreRoom').first().click();
    }
    await page.evaluate((data) => window.loadRooms(data), snapshot);
    console.log('Close, persistence, updates while hidden, empty state and recovery passed');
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
    await click('#closeRoom');
    await page.evaluate(() =>
      window.loadSession(JSON.stringify({ agent: 'miso', action: 'goal', text: 'CLI run' })),
    );
    assert.equal(await text('.teamTile b'), 'Longevidence Lab');
    await click('#menuButton');
    await click('#reopenRooms');
    await click('[aria-label="Reopen Demo"]');
    assert.deepEqual(await page.locator('.teamTile b').allTextContents(), ['Longevidence Lab', 'Demo']);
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
    await mirror.locator('#message').filter({ hasText: 'writing the results' }).waitFor({ state: 'attached' });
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
    const native = await browser.newPage();
    await native.addInitScript(() => {
      window.pocketDesktop = true;
      window.pocketRemote = 'greenhorn';
    });
    await native.goto(pathToFileURL(path.join(__dirname, 'index.html')).href);
    const worker = { phase: 'running', log: JSON.stringify({ action: 'goal', text: 'Verify the workbook' }) };
    await native.evaluate((room) => window.receiveFeed({
      sandbox: [['codex', 'Codex'], ['codex-2', 'Codex 2']],
      rooms: { codex: room, 'codex-2': { phase: 'waiting', log: '' } },
      events: [{ agent: 'miso', action: 'goal', text: 'Legacy timeline' }],
    }), worker);
    assert.deepEqual(await native.locator('.tile b').allTextContents(), ['Codex', 'Codex 2']);
    await native.locator('.tile').first().click();
    assert.equal(await native.locator('#message').textContent(), 'Verify the workbook');
    await native.evaluate(() => {
      const sandbox = Array.from({ length: 36 }, (_, i) => ['codex-' + (i + 1), 'Codex ' + (i + 1)]);
      const rooms = Object.fromEntries(sandbox.map(([id], i) => [id, {
        phase: 'running',
        log: JSON.stringify({ agent: 'miso', action: 'search', text: i % 2 ? 'Checking references' : 'Evidence'.repeat(15) }),
      }]));
      window.receiveFeed({ sandbox, rooms });
    });
    for (const [width, height] of [[1280, 720], [390, 844], [2560, 1600]]) {
      await native.setViewportSize({ width, height });
      await native.waitForFunction(() => {
        const mosaic = document.querySelector('#mosaic');
        if (Math.abs(mosaic.getBoundingClientRect().bottom - innerHeight) > 1) return false;
        const cards = document.querySelectorAll('.roomCard');
        return cards.length === 36 && [...cards].every((card) => {
          const canvas = card.querySelector('canvas');
          const bounds = card.getBoundingClientRect();
          const bubble = card.querySelector('.tileBubble');
          const box = bubble.getBoundingClientRect();
          return canvas.clientHeight >= 75 && canvas.clientWidth >= 135 &&
            canvas.width * 3 === canvas.height * 5 && getComputedStyle(canvas).objectFit === 'contain' &&
            (bubble.hidden || getComputedStyle(bubble).visibility === 'hidden' ||
              (box.top >= bounds.top && box.bottom <= bounds.bottom &&
               box.left >= bounds.left && box.right <= bounds.right));
        });
      }, null, { timeout: 5000 });
      const mosaic = native.locator('#mosaic');
      assert.equal(await mosaic.evaluate((el) => el.scrollHeight > el.clientHeight), width === 390);
      if (width === 390) await native.locator('.tile').last().scrollIntoViewIfNeeded();
      if (width === 2560) await native.locator('.tileBubble:visible').first().waitFor({ timeout: 5000 });
    }
    console.log('36-room scene sizing, scrolling and speech containment passed');
    await native.close();
    console.log('Docker workers each appear once on the remote Mac viewer');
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
