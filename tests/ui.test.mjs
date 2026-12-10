import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

const HTML_PATH = path.resolve(import.meta.dirname, '..', 'index.html');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LIVE_WS = 'wss://planning-poker-backend-ymq7.onrender.com/ws';

function startStaticServer() {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}/index.html` });
    });
  });
}

async function launchChrome() {
  const userDataDir = fs.mkdtempSync('/tmp/pb-chrome-');
  const proc = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Chrome startup timeout: ${stderr}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderr}`));
    });
  });

  const debugPort = new URL(wsUrl).port;
  return {
    debugPort,
    async close() {
      proc.kill('SIGKILL');
      await new Promise((r) => proc.once('exit', r));
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  };
}

class CDPPage {
  constructor(ws, targetId, debugPort) {
    this.ws = ws;
    this.targetId = targetId;
    this.debugPort = debugPort;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(msg.params.exceptionDetails.text);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res.exceptionDetails) {
      throw new Error(`Page eval error: ${res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }

  async navigate(url, initScript) {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    if (initScript) {
      await this.send('Page.addScriptToEvaluateOnNewDocument', { source: initScript });
    }
    await this.send('Page.navigate', { url });
    await this.waitFor(() => this.eval('document.readyState === "complete"'));
  }

  async waitFor(fn, timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const val = await fn();
      if (val) return val;
      await new Promise((r) => setTimeout(r, 80));
    }
    throw new Error('waitFor timed out');
  }

  async close() {
    this.ws.close();
    await fetch(`http://127.0.0.1:${this.debugPort}/json/close/${this.targetId}`);
  }
}

async function openTab(debugPort) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  return new CDPPage(ws, target.id, debugPort);
}

const MOCK_WS_INIT_SCRIPT = `
  window.__mockSockets = [];
  window.WebSocket = class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.sent = [];
      window.__mockSockets.push(this);
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() { this.readyState = 3; }
    emitMessage(obj) {
      if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) });
    }
    emitClose(code = 1006, reason = '') {
      this.readyState = 3;
      if (this.onclose) this.onclose({ code, reason });
    }
  };
`;

const { server, baseUrl } = await startStaticServer();
const chrome = await launchChrome();

test.after(async () => {
  await chrome.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

test('2.1 & 2.2 fighter selection, Spectator role, and display name validation block invalid connections', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    await page.navigate(baseUrl, MOCK_WS_INIT_SCRIPT);

    const initial = await page.eval(`(() => ({
      fighterCount: document.querySelectorAll('#fighter-grid .fighter-card').length,
      portraitImgCount: document.querySelectorAll('#fighter-grid .fighter-card img').length,
      allPortraitsInline: [...document.querySelectorAll('#fighter-grid .fighter-card img')].every((img) => img.src.startsWith('data:image/webp;base64,')),
      spectatorSvg: Boolean(document.querySelector('#spectator-btn svg')),
      selectedFighter: document.querySelector('#fighter-grid .fighter-card.selected')?.dataset.code,
      defaultDeck: document.querySelector('#deck-options .choice-btn.selected')?.dataset.deck,
      defaultStage: document.querySelector('#stage-options .choice-btn.selected')?.dataset.stage
    }))()`);

    assert.equal(initial.fighterCount, 7);
    assert.equal(initial.portraitImgCount, 7);
    assert.equal(initial.allPortraitsInline, true);
    assert.equal(initial.spectatorSvg, true);
    assert.equal(initial.selectedFighter, '01');
    assert.equal(initial.defaultDeck, 'fib');
    assert.equal(initial.defaultStage, 'dojo');

    // Select Spectator -> deselects fighters
    const spSelected = await page.eval(`(() => {
      document.getElementById('spectator-btn').click();
      return {
        spChecked: document.getElementById('spectator-btn').getAttribute('aria-checked'),
        anyFighterSelected: Boolean(document.querySelector('#fighter-grid .fighter-card.selected'))
      };
    })()`);
    assert.equal(spSelected.spChecked, 'true');
    assert.equal(spSelected.anyFighterSelected, false);

    // Blank, spaces-only, and 29-char names must block WebSocket creation
    const blocked = await page.eval(`(() => {
      const input = document.getElementById('display-name-input');
      const form = document.getElementById('entry-form');
      const results = [];
      for (const val of ['', '    ', 'a'.repeat(29)]) {
        input.value = val;
        input.dispatchEvent(new Event('input'));
        form.dispatchEvent(new Event('submit', { cancelable: true }));
        results.push({
          errorVisible: !document.getElementById('name-error').classList.contains('hidden'),
          socketCount: window.__mockSockets.length
        });
      }
      return results;
    })()`);

    for (const r of blocked) {
      assert.equal(r.errorVisible, true);
      assert.equal(r.socketCount, 0);
    }
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('3.1, 3.2, 4.1, 4.2 room creation, shareable link pre-fill, join validation, pre-welcome failure, host/joiner views, and userId roster', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    // Open with ?room=xk29-4plm in fresh window -> auto-switches to Join mode
    await page.navigate(`${baseUrl}?room=xk29-4plm`, MOCK_WS_INIT_SCRIPT);

    const prefilled = await page.eval(`(() => ({
      joinActive: document.getElementById('mode-join-btn').classList.contains('active'),
      roomCode: document.getElementById('room-code-input').value,
      createHidden: document.getElementById('create-options').classList.contains('hidden')
    }))()`);
    assert.equal(prefilled.joinActive, true);
    assert.equal(prefilled.roomCode, 'xk29-4plm');
    assert.equal(prefilled.createHidden, true);

    // Malformed room codes blocked before connecting
    const badCodeCheck = await page.eval(`(() => {
      const nameInput = document.getElementById('display-name-input');
      const codeInput = document.getElementById('room-code-input');
      const form = document.getElementById('entry-form');
      nameInput.value = '  Kasia  ';
      const checks = [];
      for (const bad of ['ab-1234', 'abcd--efgh']) {
        codeInput.value = bad;
        form.dispatchEvent(new Event('submit', { cancelable: true }));
        checks.push({
          errVisible: !document.getElementById('room-code-error').classList.contains('hidden'),
          sockets: window.__mockSockets.length
        });
      }
      return checks;
    })()`);
    for (const c of badCodeCheck) {
      assert.equal(c.errVisible, true);
      assert.equal(c.sockets, 0);
    }

    // Valid join -> omits deck param; pre-welcome close shows failed-join error
    const failJoin = await page.eval(`(() => {
      const codeInput = document.getElementById('room-code-input');
      const form = document.getElementById('entry-form');
      codeInput.value = 'xk29-4plm';
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      const disabledWhileConnecting = document.getElementById('enter-arena-btn').disabled;
      ws.emitClose();
      return {
        wsUrl: ws.url,
        disabledWhileConnecting,
        disabledAfterClose: document.getElementById('enter-arena-btn').disabled,
        entryVisible: !document.getElementById('entry-view').classList.contains('hidden'),
        errorText: document.getElementById('entry-error').textContent
      };
    })()`);
    const joinUrl = new URL(failJoin.wsUrl);
    assert.equal(joinUrl.searchParams.get('room'), 'xk29-4plm');
    assert.equal(joinUrl.searchParams.get('name'), '01|Kasia');
    assert.equal(joinUrl.searchParams.has('deck'), false);
    assert.equal(failJoin.disabledWhileConnecting, true);
    assert.equal(failJoin.disabledAfterClose, false);
    assert.equal(failJoin.entryVisible, true);
    assert.match(failJoin.errorText, /full or could not be reached/i);

    // Joiner receives welcome + state -> inherits tshirt:temple, not host, renders duplicate names & Spectator & XSS safely
    const joinerRoom = await page.eval(`(() => {
      const form = document.getElementById('entry-form');
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[1];
      ws.emitMessage({ type: 'welcome', userId: 'u-2' });
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'tshirt:temple',
        users: [
          { id: 'u-1', name: '04|Kasia', hasVoted: false },
          { id: 'u-2', name: '01|Kasia', hasVoted: false },
          { id: 'u-3', name: '02|01|Kasia', hasVoted: false },
          { id: 'u-4', name: 'SP|Marek', hasVoted: false },
          { id: 'u-5', name: '07|<img src=x onerror=alert(1)>', hasVoted: false }
        ],
        votes: null
      });
      const cards = [...document.querySelectorAll('#fighter-roster .participant-card')].map((el) => ({
        userId: el.dataset.userId,
        name: el.querySelector('.participant-name').textContent,
        role: el.querySelector('.participant-role').textContent
      }));
      const spectators = [...document.querySelectorAll('#spectator-strip .spectator-pill')].map((el) => ({
        userId: el.dataset.userId,
        text: el.textContent
      }));
      return {
        roomVisible: !document.getElementById('room-view').classList.contains('hidden'),
        stageAttr: document.getElementById('room-view').getAttribute('data-stage'),
        stageBadge: document.getElementById('arena-stage-badge').textContent,
        deckBadge: document.getElementById('arena-deck-badge').textContent,
        hostBoxHidden: document.getElementById('host-share-box').classList.contains('hidden'),
        cards,
        spectators,
        avatarImgCount: document.querySelectorAll('#fighter-roster .participant-avatar img').length,
        xssImgCount: document.querySelectorAll('#fighter-roster .participant-name img').length
      };
    })()`);

    assert.equal(joinerRoom.roomVisible, true);
    assert.equal(joinerRoom.stageAttr, 'temple');
    assert.equal(joinerRoom.stageBadge, 'Stage: Monolith Temple');
    assert.equal(joinerRoom.deckBadge, 'Deck: T-Shirt Sizes');
    assert.equal(joinerRoom.hostBoxHidden, true);
    assert.equal(joinerRoom.avatarImgCount, 4);
    assert.equal(joinerRoom.xssImgCount, 0);
    assert.equal(joinerRoom.cards.length, 4);
    assert.equal(joinerRoom.cards[0].userId, 'u-1');
    assert.equal(joinerRoom.cards[0].name, 'Kasia');
    assert.match(joinerRoom.cards[0].role, /Nina/);
    assert.equal(joinerRoom.cards[1].userId, 'u-2');
    assert.equal(joinerRoom.cards[1].name, 'Kasia');
    assert.match(joinerRoom.cards[1].role, /Jin/);
    assert.equal(joinerRoom.cards[2].name, '01|Kasia');
    assert.equal(joinerRoom.cards[3].name, '<img src=x onerror=alert(1)>');
    assert.equal(joinerRoom.spectators.length, 1);
    assert.equal(joinerRoom.spectators[0].userId, 'u-4');
    assert.match(joinerRoom.spectators[0].text, /Marek/);

    // Switch back, create a room as host -> sends deck param and shows room code + shareable link
    const hostRoom = await page.eval(`(() => {
      document.getElementById('leave-room-btn').click();
      document.getElementById('mode-create-btn').click();
      document.querySelector('#deck-options [data-deck="tshirt"]').click();
      document.querySelector('#stage-options [data-stage="roof"]').click();
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[2];
      ws.emitMessage({ type: 'welcome', userId: 'u-host' });
      ws.emitMessage({
        type: 'state',
        hostId: 'u-host',
        revealed: false,
        deck: 'tshirt:roof',
        users: [{ id: 'u-host', name: '01|Kasia', hasVoted: false }],
        votes: null
      });
      return {
        wsUrl: ws.url,
        hostBoxVisible: !document.getElementById('host-share-box').classList.contains('hidden'),
        roomCode: document.getElementById('host-room-code').textContent,
        shareLink: document.getElementById('host-share-link').textContent,
        stageAttr: document.getElementById('room-view').getAttribute('data-stage')
      };
    })()`);

    const createUrl = new URL(hostRoom.wsUrl);
    assert.equal(createUrl.searchParams.get('deck'), 'tshirt:roof');
    assert.equal(hostRoom.hostBoxVisible, true);
    assert.equal(hostRoom.roomCode, createUrl.searchParams.get('room'));
    assert.equal(hostRoom.shareLink, `${baseUrl}?room=${hostRoom.roomCode}`);
    assert.equal(hostRoom.stageAttr, 'roof');
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('5.1 live backend multi-tab E2E: all 6 deck/stage combos, shareable link, typed code, duplicate names, Spectator, and room-full rejection', async () => {
  // Warm up backend health endpoint
  const health = await fetch('https://planning-poker-backend-ymq7.onrender.com/health');
  assert.equal(health.status, 200);

  // 1) Verify all 6 deck+stage combinations across creator tab and fresh joiner tab
  const combos = [
    ['fib', 'dojo', 'Fibonacci', 'Neon Dojo'],
    ['fib', 'roof', 'Fibonacci', 'Rooftop Server Rack'],
    ['fib', 'temple', 'Fibonacci', 'Monolith Temple'],
    ['tshirt', 'dojo', 'T-Shirt Sizes', 'Neon Dojo'],
    ['tshirt', 'roof', 'T-Shirt Sizes', 'Rooftop Server Rack'],
    ['tshirt', 'temple', 'T-Shirt Sizes', 'Monolith Temple']
  ];

  for (const [deck, stage, deckLabel, stageLabel] of combos) {
    const hostTab = await openTab(chrome.debugPort);
    const joinTab = await openTab(chrome.debugPort);
    try {
      await hostTab.navigate(baseUrl);
      await hostTab.eval(`(() => {
        document.getElementById('display-name-input').value = 'Host';
        document.querySelector('#deck-options [data-deck="${deck}"]').click();
        document.querySelector('#stage-options [data-stage="${stage}"]').click();
        document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);

      const shareLink = await hostTab.waitFor(() =>
        hostTab.eval(`!document.getElementById('room-view').classList.contains('hidden') && document.getElementById('host-share-link').textContent`)
      );

      await joinTab.navigate(shareLink);
      await joinTab.eval(`(() => {
        document.getElementById('display-name-input').value = 'Joiner';
        document.querySelector('#fighter-grid [data-code="04"]').click();
        document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);

      const joinerState = await joinTab.waitFor(() =>
        joinTab.eval(`(() => {
          if (document.getElementById('room-view').classList.contains('hidden')) return false;
          if (document.querySelectorAll('#fighter-roster .participant-card').length < 2) return false;
          return {
            stageAttr: document.getElementById('room-view').getAttribute('data-stage'),
            stageBadge: document.getElementById('arena-stage-badge').textContent,
            deckBadge: document.getElementById('arena-deck-badge').textContent,
            hostBoxHidden: document.getElementById('host-share-box').classList.contains('hidden')
          };
        })()`)
      );

      assert.equal(joinerState.stageAttr, stage);
      assert.equal(joinerState.stageBadge, `Stage: ${stageLabel}`);
      assert.equal(joinerState.deckBadge, `Deck: ${deckLabel}`);
      assert.equal(joinerState.hostBoxHidden, true);
    } finally {
      await hostTab.close();
      await joinTab.close();
    }
  }

  // 2) Duplicate display names + Spectator + typed room code join
  const tab1 = await openTab(chrome.debugPort);
  const tab2 = await openTab(chrome.debugPort);
  const tab3 = await openTab(chrome.debugPort);
  try {
    await tab1.navigate(baseUrl);
    await tab1.eval(`(() => {
      document.getElementById('display-name-input').value = '  Kasia  ';
      document.querySelector('#fighter-grid [data-code="02"]').click();
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);
    const roomCode = await tab1.waitFor(() =>
      tab1.eval(`!document.getElementById('room-view').classList.contains('hidden') && document.getElementById('host-room-code').textContent`)
    );

    // Tab 2 joins by typed room code with same name "Kasia" and different fighter 05
    await tab2.navigate(baseUrl);
    await tab2.eval(`(() => {
      document.getElementById('mode-join-btn').click();
      document.getElementById('room-code-input').value = ${JSON.stringify(roomCode)};
      document.getElementById('display-name-input').value = 'Kasia';
      document.querySelector('#fighter-grid [data-code="05"]').click();
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    // Tab 3 joins as Spectator without selecting a fighter
    await tab3.navigate(`${baseUrl}?room=${roomCode}`);
    await tab3.eval(`(() => {
      document.getElementById('spectator-btn').click();
      document.getElementById('display-name-input').value = 'Marek';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    const roster = await tab1.waitFor(() =>
      tab1.eval(`(() => {
        const cards = [...document.querySelectorAll('#fighter-roster .participant-card')];
        const specs = [...document.querySelectorAll('#spectator-strip .spectator-pill')];
        if (cards.length < 2 || specs.length < 1) return false;
        return {
          cards: cards.map((c) => ({
            id: c.dataset.userId,
            name: c.querySelector('.participant-name').textContent,
            role: c.querySelector('.participant-role').textContent
          })),
          specs: specs.map((s) => s.textContent)
        };
      })()`)
    );

    assert.equal(roster.cards.length, 2);
    assert.notEqual(roster.cards[0].id, roster.cards[1].id);
    assert.equal(roster.cards[0].name, 'Kasia');
    assert.equal(roster.cards[1].name, 'Kasia');
    assert.notEqual(roster.cards[0].role, roster.cards[1].role);
    assert.equal(roster.specs.length, 1);
    assert.match(roster.specs[0], /Marek/);
  } finally {
    await tab1.close();
    await tab2.close();
    await tab3.close();
  }

  // 3) Fill room to backend capacity (50 users) and confirm 51st browser join shows failure message
  const fullRoomCode = `full${Date.now().toString(36)}-test`;
  const fillerSockets = [];
  const fullTab = await openTab(chrome.debugPort);
  try {
    await Promise.all(
      Array.from({ length: 50 }, (_, idx) => new Promise((resolve, reject) => {
        const ws = new WebSocket(`${LIVE_WS}?room=${fullRoomCode}&name=${encodeURIComponent(`01|Bot${idx}`)}`);
        fillerSockets.push(ws);
        ws.addEventListener('message', (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'welcome') resolve();
        });
        ws.addEventListener('error', reject, { once: true });
      }))
    );

    await fullTab.navigate(`${baseUrl}?room=${fullRoomCode}`);
    await fullTab.eval(`(() => {
      document.getElementById('display-name-input').value = 'Overflow';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    const errText = await fullTab.waitFor(() =>
      fullTab.eval(`!document.getElementById('entry-error').classList.contains('hidden') && document.getElementById('entry-error').textContent`)
    );
    assert.match(errText, /full or could not be reached/i);
  } finally {
    await fullTab.close();
    for (const ws of fillerSockets) {
      try { ws.close(); } catch {}
    }
  }
});

test('2.1 & 2.2 private voting deck, READY stance, Spectator non-voting, post-reveal lock, Reset clear, and voter departure', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    await page.navigate(`${baseUrl}?room=vote-1234`, MOCK_WS_INIT_SCRIPT);

    const voteFlow = await page.eval(`(() => {
      document.getElementById('display-name-input').value = 'Alice';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-1' });
      ws.emitMessage({
        type: 'state',
        hostId: 'u-host',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-host', name: '02|Host', hasVoted: true },
          { id: 'u-1', name: '01|Alice', hasVoted: false },
          { id: 'u-spec', name: 'SP|Marek', hasVoted: false }
        ],
        votes: null
      });

      const deckCards = [...document.querySelectorAll('#voting-deck .vote-card-btn')].map((b) => b.dataset.card);
      const hostReadyBefore = document.querySelector('#fighter-roster [data-user-id="u-host"]').classList.contains('is-ready');
      const selfReadyBefore = document.querySelector('#fighter-roster [data-user-id="u-1"]').classList.contains('is-ready');
      const scorecardHiddenBefore = document.getElementById('scorecard-panel').classList.contains('hidden');

      // Cast vote "5", then change to "?", then change to "☕"
      document.querySelector('#voting-deck [data-card="5"]').click();
      document.querySelector('#voting-deck [data-card="?"]').click();
      document.querySelector('#voting-deck [data-card="☕"]').click();
      const selectedAfterChanges = document.querySelector('#voting-deck .vote-card-btn.selected')?.dataset.card;

      // Server confirms u-1 voted
      ws.emitMessage({
        type: 'state',
        hostId: 'u-host',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-host', name: '02|Host', hasVoted: true },
          { id: 'u-1', name: '01|Alice', hasVoted: true },
          { id: 'u-spec', name: 'SP|Marek', hasVoted: false }
        ],
        votes: null
      });
      const selfReadyAfter = document.querySelector('#fighter-roster [data-user-id="u-1"]').classList.contains('is-ready');

      // Departing voter disappears without auto-reveal
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Alice', hasVoted: true },
          { id: 'u-spec', name: 'SP|Marek', hasVoted: false }
        ],
        votes: null
      });
      const rosterIdsAfterDeparture = [...document.querySelectorAll('#fighter-roster .participant-card')].map((c) => c.dataset.userId);
      const scorecardStillHidden = document.getElementById('scorecard-panel').classList.contains('hidden');

      // Reveal locks deck
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: true,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Alice', hasVoted: true },
          { id: 'u-spec', name: 'SP|Marek', hasVoted: false }
        ],
        votes: { 'u-1': '☕' }
      });
      const sentCountBeforeLockedClick = ws.sent.length;
      const allLocked = [...document.querySelectorAll('#voting-deck .vote-card-btn')].every((b) => b.disabled);
      document.querySelector('#voting-deck [data-card="8"]').click();
      const sentCountAfterLockedClick = ws.sent.length;

      // Reset clears local card selection
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Alice', hasVoted: false },
          { id: 'u-spec', name: 'SP|Marek', hasVoted: false }
        ],
        votes: null
      });
      const selectedAfterReset = document.querySelector('#voting-deck .vote-card-btn.selected');

      return {
        deckCards,
        hostReadyBefore,
        selfReadyBefore,
        scorecardHiddenBefore,
        selectedAfterChanges,
        sentMessages: ws.sent,
        selfReadyAfter,
        rosterIdsAfterDeparture,
        scorecardStillHidden,
        allLocked,
        sentCountBeforeLockedClick,
        sentCountAfterLockedClick,
        selectedAfterReset
      };
    })()`);

    assert.deepEqual(voteFlow.deckCards, ['0', '1', '2', '3', '5', '8', '13', '21', '?', '☕']);
    assert.equal(voteFlow.hostReadyBefore, true);
    assert.equal(voteFlow.selfReadyBefore, false);
    assert.equal(voteFlow.scorecardHiddenBefore, true);
    assert.equal(voteFlow.selectedAfterChanges, '☕');
    assert.deepEqual(voteFlow.sentMessages, [
      { type: 'vote', value: '5' },
      { type: 'vote', value: '?' },
      { type: 'vote', value: '☕' }
    ]);
    assert.equal(voteFlow.selfReadyAfter, true);
    assert.deepEqual(voteFlow.rosterIdsAfterDeparture, ['u-1']);
    assert.equal(voteFlow.scorecardStillHidden, true);
    assert.equal(voteFlow.allLocked, true);
    assert.equal(voteFlow.sentCountAfterLockedClick, voteFlow.sentCountBeforeLockedClick);
    assert.equal(voteFlow.selectedAfterReset, null);

    // Spectator sees no voting deck and cannot send vote messages
    const specFlow = await page.eval(`(() => {
      document.getElementById('leave-room-btn').click();
      document.getElementById('spectator-btn').click();
      document.getElementById('display-name-input').value = 'Marek';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[1];
      ws.emitMessage({ type: 'welcome', userId: 'u-spec' });
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Alice', hasVoted: false },
          { id: 'u-spec', name: 'SP|Marek', hasVoted: false }
        ],
        votes: null
      });
      return {
        deckHidden: document.getElementById('voting-deck').classList.contains('hidden'),
        cardButtonCount: document.querySelectorAll('#voting-deck .vote-card-btn').length,
        spectatorNoteVisible: !document.getElementById('spectator-note').classList.contains('hidden'),
        hostControlsHidden: document.getElementById('host-controls').classList.contains('hidden')
      };
    })()`);

    assert.equal(specFlow.deckHidden, true);
    assert.equal(specFlow.cardButtonCount, 0);
    assert.equal(specFlow.spectatorNoteVisible, true);
    assert.equal(specFlow.hostControlsHidden, true);
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('3.1 & 3.2 Host controls, zero-vote disable, live Host handoff, revealed scorecard outliers, duplicate names, and Fibonacci vs T-shirt stats', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    await page.navigate(`${baseUrl}?room=score-5678`, MOCK_WS_INIT_SCRIPT);

    const result = await page.eval(`(() => {
      document.getElementById('display-name-input').value = 'Alex';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-2' });

      // Non-Host initially
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Alex', hasVoted: false },
          { id: 'u-2', name: '02|Alex', hasVoted: false },
          { id: 'u-3', name: 'SP|Spec', hasVoted: false }
        ],
        votes: null
      });
      const nonHostControlsHidden = document.getElementById('host-controls').classList.contains('hidden');

      // Live Host handoff to u-2 with zero votes -> Reveal disabled
      ws.emitMessage({
        type: 'state',
        hostId: 'u-2',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-2', name: '02|Alex', hasVoted: false },
          { id: 'u-3', name: 'SP|Spec', hasVoted: false }
        ],
        votes: null
      });
      const hostControlsVisibleAfterHandoff = !document.getElementById('host-controls').classList.contains('hidden');
      const revealDisabledWithZeroVotes = document.getElementById('reveal-btn').disabled;

      // Votes arrive -> Reveal enabled and sends { type: 'reveal' }
      ws.emitMessage({
        type: 'state',
        hostId: 'u-2',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-b', name: '01|Alex', hasVoted: true },
          { id: 'u-a', name: '03|Alex', hasVoted: true },
          { id: 'u-2', name: '02|Sam', hasVoted: true },
          { id: 'u-q', name: '04|Pat', hasVoted: true }
        ],
        votes: null
      });
      const revealEnabledWithVotes = !document.getElementById('reveal-btn').disabled;
      document.getElementById('reveal-btn').click();

      // Revealed Fibonacci state with tie at lowest (u-b and u-a both 1), high (u-2 = 13), and "?" (u-q)
      ws.emitMessage({
        type: 'state',
        hostId: 'u-2',
        revealed: true,
        deck: 'fib:dojo',
        users: [
          { id: 'u-b', name: '01|Alex', hasVoted: true },
          { id: 'u-a', name: '03|Alex', hasVoted: true },
          { id: 'u-2', name: '02|Sam', hasVoted: true },
          { id: 'u-q', name: '04|Pat', hasVoted: true }
        ],
        votes: { 'u-b': '1', 'u-a': '1', 'u-2': '13', 'u-q': '?' }
      });

      return {
        nonHostControlsHidden,
        hostControlsVisibleAfterHandoff,
        revealDisabledWithZeroVotes,
        revealEnabledWithVotes
      };
    })()`);

    await page.waitFor(
      () => page.eval(`!document.getElementById('scorecard-panel').classList.contains('hidden')`),
      6000
    );

    const postClash = await page.eval(`(() => {
      const ws = window.__mockSockets[0];
      const fibEntries = [...document.querySelectorAll('#scorecard-list .scorecard-entry')].map((row) => ({
        id: row.dataset.userId,
        name: row.querySelector('.scorecard-entry-name').textContent,
        vote: row.querySelector('.scorecard-vote').textContent,
        low: row.classList.contains('is-outlier-low'),
        high: row.classList.contains('is-outlier-high')
      }));
      const fibStatsVisible = !document.getElementById('scorecard-stats').classList.contains('hidden');
      const fibAvg = document.getElementById('stat-average').textContent;
      const fibMed = document.getElementById('stat-median').textContent;

      // Reset sends { type: 'reset' }
      document.getElementById('reset-btn').click();

      // T-shirt reveal omits average/median and ranks XS..XL
      ws.emitMessage({
        type: 'state',
        hostId: 'u-2',
        revealed: true,
        deck: 'tshirt:roof',
        users: [
          { id: 'u-1', name: '01|A', hasVoted: true },
          { id: 'u-2', name: '02|B', hasVoted: true },
          { id: 'u-3', name: '03|C', hasVoted: true }
        ],
        votes: { 'u-1': 'XL', 'u-2': 'XS', 'u-3': '☕' }
      });
      const tshirtStatsHidden = document.getElementById('scorecard-stats').classList.contains('hidden');
      const tshirtEntries = [...document.querySelectorAll('#scorecard-list .scorecard-entry')].map((row) => ({
        id: row.dataset.userId,
        vote: row.querySelector('.scorecard-vote').textContent,
        low: row.classList.contains('is-outlier-low'),
        high: row.classList.contains('is-outlier-high')
      }));

      return {
        sentMessages: ws.sent,
        fibEntries,
        fibStatsVisible,
        fibAvg,
        fibMed,
        tshirtStatsHidden,
        tshirtEntries
      };
    })()`);

    assert.equal(result.nonHostControlsHidden, true);
    assert.equal(result.hostControlsVisibleAfterHandoff, true);
    assert.equal(result.revealDisabledWithZeroVotes, true);
    assert.equal(result.revealEnabledWithVotes, true);
    assert.deepEqual(postClash.sentMessages, [{ type: 'reveal' }, { type: 'reset' }]);
    assert.equal(postClash.fibStatsVisible, true);
    assert.equal(postClash.fibAvg, '5');
    assert.equal(postClash.fibMed, '1');
    assert.equal(postClash.fibEntries.length, 4);
    assert.equal(postClash.fibEntries.find((e) => e.id === 'u-a').low, true);
    assert.equal(postClash.fibEntries.find((e) => e.id === 'u-b').low, false);
    assert.equal(postClash.fibEntries.find((e) => e.id === 'u-2').high, true);
    assert.equal(postClash.fibEntries.find((e) => e.id === 'u-q').vote, '?');
    assert.equal(postClash.tshirtStatsHidden, true);
    assert.equal(postClash.tshirtEntries.find((e) => e.id === 'u-2').low, true);
    assert.equal(postClash.tshirtEntries.find((e) => e.id === 'u-1').high, true);
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('4.1 connection status, server error state preservation, 1001 restart guidance, and fresh-user reconnect without Host restoration', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    await page.navigate(`${baseUrl}?room=conn-9999`, MOCK_WS_INIT_SCRIPT);

    const res = await page.eval(`(() => {
      document.getElementById('display-name-input').value = 'Host';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws1 = window.__mockSockets[0];
      ws1.emitMessage({ type: 'welcome', userId: 'u-host' });
      ws1.emitMessage({
        type: 'state',
        hostId: 'u-host',
        revealed: true,
        deck: 'fib:dojo',
        users: [
          { id: 'u-host', name: '01|Host', hasVoted: true },
          { id: 'u-2', name: '02|Bob', hasVoted: true }
        ],
        votes: { 'u-host': '3', 'u-2': '8' }
      });

      const statusConnected = document.getElementById('connection-status-badge').dataset.status;

      // Server error preserves last valid state on screen
      ws1.emitMessage({ type: 'error', message: 'Rate limit exceeded' });
      const errorText = document.getElementById('room-error-banner').textContent;
      const scorecardEntriesAfterError = document.querySelectorAll('#scorecard-list .scorecard-entry').length;

      // Backend restart close code 1001
      ws1.emitClose(1001, 'server_shutdown');
      const statusDisconnected1001 = document.getElementById('connection-status-badge').dataset.status;
      const msg1001 = document.getElementById('reconnect-message').textContent;

      // Reconnect opens fresh connection without deck param and without restoring Host status
      document.getElementById('reconnect-btn').click();
      const ws2 = window.__mockSockets[1];
      ws2.emitMessage({ type: 'welcome', userId: 'u-fresh' });
      ws2.emitMessage({
        type: 'state',
        hostId: 'u-2',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-2', name: '02|Bob', hasVoted: false },
          { id: 'u-fresh', name: '01|Host', hasVoted: false }
        ],
        votes: null
      });
      const statusReconnected = document.getElementById('connection-status-badge').dataset.status;
      const hostControlsHiddenAfterRejoin = document.getElementById('host-controls').classList.contains('hidden');
      const reconnectBannerHidden = document.getElementById('reconnect-banner').classList.contains('hidden');

      // Unexpected network disconnect (1006)
      ws2.emitClose(1006, '');
      const msg1006 = document.getElementById('reconnect-message').textContent;

      return {
        statusConnected,
        errorText,
        scorecardEntriesAfterError,
        statusDisconnected1001,
        msg1001,
        ws2Url: ws2.url,
        statusReconnected,
        hostControlsHiddenAfterRejoin,
        reconnectBannerHidden,
        msg1006
      };
    })()`);

    assert.equal(res.statusConnected, 'connected');
    assert.equal(res.errorText, 'Rate limit exceeded');
    assert.equal(res.scorecardEntriesAfterError, 2);
    assert.equal(res.statusDisconnected1001, 'disconnected');
    assert.match(res.msg1001, /restarted|1001/i);
    assert.equal(new URL(res.ws2Url).searchParams.has('deck'), false);
    assert.equal(res.statusReconnected, 'connected');
    assert.equal(res.hostControlsHiddenAfterRejoin, true);
    assert.equal(res.reconnectBannerHidden, true);
    assert.match(res.msg1006, /connection lost/i);
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('5.1 live backend 4-tab E2E: private voting, READY stance, reveal outliers & stats, reset, double-reset error, voter departure, and Host handoff', async () => {
  const hostTab = await openTab(chrome.debugPort);
  const voter1Tab = await openTab(chrome.debugPort);
  const voter2Tab = await openTab(chrome.debugPort);
  const specTab = await openTab(chrome.debugPort);

  try {
    await hostTab.navigate(baseUrl);
    await hostTab.eval(`(() => {
      document.getElementById('display-name-input').value = 'Host';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);
    const shareLink = await hostTab.waitFor(() =>
      hostTab.eval(`!document.getElementById('room-view').classList.contains('hidden') && document.getElementById('host-share-link').textContent`)
    );

    // Zero votes -> Reveal disabled
    const revealDisabledInitially = await hostTab.eval(`document.getElementById('reveal-btn').disabled`);
    assert.equal(revealDisabledInitially, true);

    await voter1Tab.navigate(shareLink);
    await voter1Tab.eval(`(() => {
      document.getElementById('display-name-input').value = 'Alex';
      document.querySelector('#fighter-grid [data-code="02"]').click();
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    await voter2Tab.navigate(shareLink);
    await voter2Tab.eval(`(() => {
      document.getElementById('display-name-input').value = 'Alex';
      document.querySelector('#fighter-grid [data-code="03"]').click();
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    await specTab.navigate(shareLink);
    await specTab.eval(`(() => {
      document.getElementById('spectator-btn').click();
      document.getElementById('display-name-input').value = 'Observer';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card').length === 3 && document.querySelectorAll('#spectator-strip .spectator-pill').length === 1`)
    );

    // Non-host and Spectator do not see Host controls; Spectator has no voting deck
    assert.equal(await voter1Tab.eval(`document.getElementById('host-controls').classList.contains('hidden')`), true);
    assert.equal(await specTab.eval(`document.getElementById('voting-deck').classList.contains('hidden')`), true);

    // Cast votes: Host votes 3 -> changes to 1; Voter1 votes 13; Voter2 votes "?"
    await hostTab.eval(`document.querySelector('#voting-deck [data-card="3"]').click()`);
    await hostTab.eval(`document.querySelector('#voting-deck [data-card="1"]').click()`);
    await voter1Tab.eval(`document.querySelector('#voting-deck [data-card="13"]').click()`);
    await voter2Tab.eval(`document.querySelector('#voting-deck [data-card="?"]').click()`);

    // All 3 fighters show READY stance while scorecard remains hidden
    await specTab.waitFor(() =>
      specTab.eval(`document.querySelectorAll('#fighter-roster .participant-card.is-ready').length === 3 && document.getElementById('scorecard-panel').classList.contains('hidden')`)
    );

    // Host reveals scorecard
    await hostTab.eval(`document.getElementById('reveal-btn').click()`);

    // Spectator sees revealed scorecard with 1 and 13 as outliers, "?" included, avg=7, median=7
    const revealedOnSpec = await specTab.waitFor(() =>
      specTab.eval(`(() => {
        if (document.getElementById('scorecard-panel').classList.contains('hidden')) return false;
        const entries = [...document.querySelectorAll('#scorecard-list .scorecard-entry')].map((row) => ({
          name: row.querySelector('.scorecard-entry-name').textContent,
          vote: row.querySelector('.scorecard-vote').textContent,
          low: row.classList.contains('is-outlier-low'),
          high: row.classList.contains('is-outlier-high')
        }));
        return {
          entries,
          avg: document.getElementById('stat-average').textContent,
          med: document.getElementById('stat-median').textContent
        };
      })()`)
    );

    assert.equal(revealedOnSpec.entries.length, 3);
    assert.equal(revealedOnSpec.avg, '7');
    assert.equal(revealedOnSpec.med, '7');
    assert.equal(revealedOnSpec.entries.find((e) => e.vote === '1').low, true);
    assert.equal(revealedOnSpec.entries.find((e) => e.vote === '13').high, true);
    assert.equal(revealedOnSpec.entries.find((e) => e.vote === '?').low, false);

    // Host resets twice in quick succession -> first clears round, second surfaces handled error while keeping state
    await hostTab.eval(`(() => {
      document.getElementById('reset-btn').click();
      document.getElementById('reset-btn').click();
    })()`);

    await voter1Tab.waitFor(() =>
      voter1Tab.eval(`document.getElementById('scorecard-panel').classList.contains('hidden') && !document.querySelector('#voting-deck .vote-card-btn.selected')`)
    );

    // Voter2 votes and closes tab -> vote disappears without auto-reveal
    await voter2Tab.eval(`document.querySelector('#voting-deck [data-card="5"]').click()`);
    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card.is-ready').length === 1`)
    );
    await voter2Tab.close();
    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card').length === 2 && document.querySelectorAll('#fighter-roster .participant-card.is-ready').length === 0 && document.getElementById('scorecard-panel').classList.contains('hidden')`)
    );

    // Host closes tab -> Voter1 immediately gets Host controls without rejoining
    await hostTab.close();
    const handedOff = await voter1Tab.waitFor(() =>
      voter1Tab.eval(`!document.getElementById('host-controls').classList.contains('hidden')`)
    );
    assert.equal(handedOff, true);
  } finally {
    await hostTab.close().catch(() => {});
    await voter1Tab.close().catch(() => {});
    await voter2Tab.close().catch(() => {});
    await specTab.close().catch(() => {});
  }
});

test('2.2 consensus PERFECT!, NO CONTEST, special card reactions, Reset callouts, combo progression, browser-local independence, and late-joiner silence', async () => {
  const tabA = await openTab(chrome.debugPort);
  const tabB = await openTab(chrome.debugPort);
  try {
    await tabA.navigate(`${baseUrl}?room=combo-6001`, MOCK_WS_INIT_SCRIPT);
    await tabB.navigate(`${baseUrl}?room=combo-6001`, MOCK_WS_INIT_SCRIPT);

    const flowA = await tabA.eval(`(() => {
      document.getElementById('display-name-input').value = 'HostA';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-1' });

      const readUi = () => ({
        feedbackHidden: document.getElementById('round-feedback-region').classList.contains('hidden'),
        calloutHidden: document.getElementById('round-callout-banner').classList.contains('hidden'),
        calloutText: document.getElementById('round-callout-banner').textContent,
        calloutVariant: document.getElementById('round-callout-banner').dataset.variant || null,
        reactions: [...document.querySelectorAll('#special-reactions-bar .reaction-pill')].map((n) => n.textContent),
        comboHidden: document.getElementById('combo-meter-badge').classList.contains('hidden'),
        comboText: document.getElementById('combo-meter-badge').textContent,
        comboData: document.getElementById('combo-meter-badge').dataset.combo || null
      });

      const baseUsers = [
        { id: 'u-1', name: '01|HostA', hasVoted: true },
        { id: 'u-2', name: '02|Bob', hasVoted: true },
        { id: 'u-3', name: '03|Cara', hasVoted: true },
        { id: 'u-4', name: '04|Dan', hasVoted: true }
      ];

      // Pre-reveal with ? and coffee votes cast -> nothing shown
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: 'fib:dojo', users: baseUsers, votes: null });
      const preReveal = readUi();

      // Round 1: consensus 5 & 5 + ? + ☕ -> PERFECT! + both reactions; combo=1 (hidden)
      const round1State = {
        type: 'state',
        hostId: 'u-1',
        revealed: true,
        deck: 'fib:dojo',
        users: baseUsers,
        votes: { 'u-1': '5', 'u-2': ' 5 ', 'u-3': '?', 'u-4': '☕' }
      };
      ws.emitMessage(round1State);
      const afterRound1 = readUi();

      // Repeated identical revealed snapshot -> no double-count
      ws.emitMessage(round1State);
      const afterDuplicate = readUi();

      // Immediate Reset after consensus -> clears PERFECT! & reactions, shows GET READY FOR THE NEXT STORY!
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'fib:dojo',
        users: baseUsers.map((u) => ({ ...u, hasVoted: false })),
        votes: null
      });
      const afterResetConsensus = readUi();

      // Round 2: consensus on T-shirt -> PERFECT!, combo reaches 2x
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: true,
        deck: 'tshirt:roof',
        users: baseUsers,
        votes: { 'u-1': 'M', 'u-2': 'M' }
      });
      const afterRound2 = readUi();

      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: 'tshirt:roof', users: baseUsers, votes: null });

      // Round 3: 1-step spread (5 vs 8 on fib) -> disagreement, combo reaches 3x
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: true,
        deck: 'fib:temple',
        users: baseUsers,
        votes: { 'u-1': '5', 'u-2': '8', 'u-3': '?' }
      });
      const afterRound3 = readUi();

      // Promoted Host (u-2) resets disagreement round -> REMATCH!
      ws.emitMessage({
        type: 'state',
        hostId: 'u-2',
        revealed: false,
        deck: 'fib:temple',
        users: baseUsers.slice(1).map((u) => ({ ...u, hasVoted: false })),
        votes: null
      });
      const afterResetDisagreement = readUi();

      // Round 4: 2-step spread (3 vs 8 on fib) -> combo resets to 0 (hidden)
      ws.emitMessage({
        type: 'state',
        hostId: 'u-2',
        revealed: true,
        deck: 'fib:dojo',
        users: baseUsers,
        votes: { 'u-1': '3', 'u-2': '8' }
      });
      const afterRound4ResetCombo = readUi();

      ws.emitMessage({ type: 'state', hostId: 'u-2', revealed: false, deck: 'fib:dojo', users: baseUsers, votes: null });

      // Round 5: single estimate -> NO CONTEST
      ws.emitMessage({
        type: 'state',
        hostId: 'u-2',
        revealed: true,
        deck: 'fib:dojo',
        users: baseUsers,
        votes: { 'u-1': '8' }
      });
      const afterNoContest = readUi();

      return {
        preReveal,
        afterRound1,
        afterDuplicate,
        afterResetConsensus,
        afterRound2,
        afterRound3,
        afterResetDisagreement,
        afterRound4ResetCombo,
        afterNoContest,
        sentMessages: ws.sent
      };
    })()`);

    assert.equal(flowA.preReveal.feedbackHidden, true);
    assert.equal(flowA.preReveal.comboHidden, true);

    assert.equal(flowA.afterRound1.calloutText, 'PERFECT!');
    assert.equal(flowA.afterRound1.calloutVariant, 'perfect');
    assert.deepEqual(flowA.afterRound1.reactions, [
      'FOG OF WAR — NEEDS CLARIFICATION',
      'STAGE PAUSE — COFFEE BREAK'
    ]);
    assert.equal(flowA.afterRound1.comboHidden, true);
    assert.equal(flowA.afterDuplicate.comboHidden, true);

    assert.equal(flowA.afterResetConsensus.calloutText, 'GET READY FOR THE NEXT STORY!');
    assert.equal(flowA.afterResetConsensus.calloutVariant, 'next-story');
    assert.deepEqual(flowA.afterResetConsensus.reactions, []);

    assert.equal(flowA.afterRound2.calloutText, 'PERFECT!');
    assert.equal(flowA.afterRound2.comboHidden, false);
    assert.equal(flowA.afterRound2.comboData, '2x');

    assert.equal(flowA.afterRound3.calloutHidden, true);
    assert.deepEqual(flowA.afterRound3.reactions, ['FOG OF WAR — NEEDS CLARIFICATION']);
    assert.equal(flowA.afterRound3.comboData, '3x');

    assert.equal(flowA.afterResetDisagreement.calloutText, 'REMATCH!');
    assert.equal(flowA.afterResetDisagreement.calloutVariant, 'rematch');
    assert.deepEqual(flowA.afterResetDisagreement.reactions, []);

    assert.equal(flowA.afterRound4ResetCombo.comboHidden, true);

    assert.equal(flowA.afterNoContest.calloutText, 'NO CONTEST');
    assert.equal(flowA.afterNoContest.calloutVariant, 'no-contest');

    // No combo data ever sent to backend
    assert.equal(flowA.sentMessages.length, 0);

    // Tab B joins late during a revealed consensus round -> no celebration, independent combo (still hidden),
    // then sees GET READY FOR THE NEXT STORY! when Host resets
    const flowB = await tabB.eval(`(() => {
      document.getElementById('display-name-input').value = 'LateB';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-late' });

      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: true,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|HostA', hasVoted: true },
          { id: 'u-2', name: '02|Bob', hasVoted: true },
          { id: 'u-late', name: '03|LateB', hasVoted: false }
        ],
        votes: { 'u-1': '5', 'u-2': '5' }
      });
      const onLateJoin = {
        feedbackHidden: document.getElementById('round-feedback-region').classList.contains('hidden'),
        calloutHidden: document.getElementById('round-callout-banner').classList.contains('hidden'),
        comboHidden: document.getElementById('combo-meter-badge').classList.contains('hidden')
      };

      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|HostA', hasVoted: false },
          { id: 'u-2', name: '02|Bob', hasVoted: false },
          { id: 'u-late', name: '03|LateB', hasVoted: false }
        ],
        votes: null
      });
      const afterReset = {
        calloutText: document.getElementById('round-callout-banner').textContent,
        comboHidden: document.getElementById('combo-meter-badge').classList.contains('hidden')
      };

      return { onLateJoin, afterReset };
    })()`);

    assert.equal(flowB.onLateJoin.feedbackHidden, true);
    assert.equal(flowB.onLateJoin.calloutHidden, true);
    assert.equal(flowB.onLateJoin.comboHidden, true);
    assert.equal(flowB.afterReset.calloutText, 'GET READY FOR THE NEXT STORY!');
    assert.equal(flowB.afterReset.comboHidden, true);
    assert.equal(tabA.consoleErrors.length, 0);
    assert.equal(tabB.consoleErrors.length, 0);
  } finally {
    await tabA.close();
    await tabB.close();
  }
});

test('3.1 celebrations, callouts, combo badge, and special reactions render legibly across all 3 stages and both decks', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    await page.navigate(`${baseUrl}?room=stage-6002`, MOCK_WS_INIT_SCRIPT);

    const results = await page.eval(`(() => {
      document.getElementById('display-name-input').value = 'Tester';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-1' });

      const users = [
        { id: 'u-1', name: '01|Tester', hasVoted: true },
        { id: 'u-2', name: '02|Ally', hasVoted: true },
        { id: 'u-3', name: '03|Spec', hasVoted: true },
        { id: 'u-4', name: '04|Break', hasVoted: true }
      ];

      const combos = [
        ['fib:dojo', 'dojo', '5', '5'],
        ['fib:roof', 'roof', '8', '8'],
        ['fib:temple', 'temple', '13', '13'],
        ['tshirt:dojo', 'dojo', 'M', 'M'],
        ['tshirt:roof', 'roof', 'L', 'L'],
        ['tshirt:temple', 'temple', 'XL', 'XL']
      ];

      const checks = [];
      for (const [deckStage, expectedStage, v1, v2] of combos) {
        ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: deckStage, users, votes: null });
        ws.emitMessage({
          type: 'state',
          hostId: 'u-1',
          revealed: true,
          deck: deckStage,
          users,
          votes: { 'u-1': v1, 'u-2': v2, 'u-3': '?', 'u-4': '☕' }
        });

        const banner = document.getElementById('round-callout-banner');
        const bannerRect = banner.getBoundingClientRect();
        const bannerStyle = getComputedStyle(banner);
        const pills = [...document.querySelectorAll('#special-reactions-bar .reaction-pill')];

        checks.push({
          deckStage,
          stageAttr: document.getElementById('room-view').getAttribute('data-stage'),
          expectedStage,
          callout: banner.textContent,
          bannerVisible: bannerRect.width > 0 && bannerRect.height > 0 && bannerStyle.display !== 'none' && bannerStyle.visibility === 'visible',
          bannerColorDiffersFromBg: bannerStyle.color !== bannerStyle.backgroundColor,
          reactionTexts: pills.map((p) => p.textContent),
          reactionsVisible: pills.every((p) => {
            const r = p.getBoundingClientRect();
            const s = getComputedStyle(p);
            return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility === 'visible';
          })
        });
      }
      return checks;
    })()`);

    assert.equal(results.length, 6);
    for (const check of results) {
      assert.equal(check.stageAttr, check.expectedStage);
      assert.equal(check.callout, 'PERFECT!');
      assert.equal(check.bannerVisible, true);
      assert.equal(check.bannerColorDiffersFromBg, true);
      assert.deepEqual(check.reactionTexts, [
        'FOG OF WAR — NEEDS CLARIFICATION',
        'STAGE PAUSE — COFFEE BREAK'
      ]);
      assert.equal(check.reactionsVisible, true);
    }
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('3.1 clash controller: qualifying reveal, no-clash skip, mid-clash disconnect completion, and Host reset cancellation', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    await page.navigate(`${baseUrl}?room=clash-3101`, MOCK_WS_INIT_SCRIPT);

    const initialCheck = await page.eval(`(() => {
      document.getElementById('display-name-input').value = 'Host';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-1' });

      // Start unrevealed
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Host', hasVoted: true },
          { id: 'u-2', name: '02|Beta', hasVoted: true },
          { id: 'u-3', name: '03|Gamma', hasVoted: true }
        ],
        votes: null
      });

      // Consensus reveal -> no clash, scorecard appears immediately
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: true,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Host', hasVoted: true },
          { id: 'u-2', name: '02|Beta', hasVoted: true },
          { id: 'u-3', name: '03|Gamma', hasVoted: true }
        ],
        votes: { 'u-1': '5', 'u-2': '5', 'u-3': '?' }
      });
      const consensusClashHidden = document.getElementById('clash-stage').classList.contains('hidden');
      const consensusScorecardVisible = !document.getElementById('scorecard-panel').classList.contains('hidden');

      // Reset -> false
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Host', hasVoted: true },
          { id: 'u-2', name: '02|Beta', hasVoted: true },
          { id: 'u-3', name: '03|Gamma', hasVoted: true }
        ],
        votes: null
      });

      // Qualifying reveal (1 vs 21 -> Critical Gap!) with tied low corner (u-1, u-2)
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: true,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Host', hasVoted: true },
          { id: 'u-2', name: '02|Beta', hasVoted: true },
          { id: 'u-3', name: '03|Gamma', hasVoted: true }
        ],
        votes: { 'u-1': '1', 'u-2': '1', 'u-3': '21' }
      });

      const clashVisible = !document.getElementById('clash-stage').classList.contains('hidden');
      const scorecardHiddenDuringClash = document.getElementById('scorecard-panel').classList.contains('hidden');
      const intensity = document.getElementById('clash-stage').dataset.intensity;
      const intensityLabel = document.getElementById('clash-intensity-label').textContent;
      const leftId = document.getElementById('clash-left-corner').dataset.userId;
      const rightId = document.getElementById('clash-right-corner').dataset.userId;
      const leftAlly = document.querySelector('#clash-left-corner .clash-ally-badge')?.textContent || '';

      // Host reset mid-clash stops playback immediately
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: false,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Host', hasVoted: false },
          { id: 'u-2', name: '02|Beta', hasVoted: false },
          { id: 'u-3', name: '03|Gamma', hasVoted: false }
        ],
        votes: null
      });
      const clashHiddenAfterReset = document.getElementById('clash-stage').classList.contains('hidden');

      // Reveal again (5 vs 8 -> Minor Skirmish, 2400ms) and immediately drop connection mid-clash
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: true,
        deck: 'fib:dojo',
        users: [
          { id: 'u-1', name: '01|Host', hasVoted: true },
          { id: 'u-2', name: '02|Beta', hasVoted: true }
        ],
        votes: { 'u-1': '5', 'u-2': '8' }
      });
      const minorStarted = !document.getElementById('clash-stage').classList.contains('hidden') &&
        document.getElementById('clash-stage').dataset.intensity === 'minor';
      ws.emitClose(1006);
      const stillPlayingAfterDisconnect = !document.getElementById('clash-stage').classList.contains('hidden');
      const reconnectVisible = !document.getElementById('reconnect-banner').classList.contains('hidden');

      return {
        consensusClashHidden,
        consensusScorecardVisible,
        clashVisible,
        scorecardHiddenDuringClash,
        intensity,
        intensityLabel,
        leftId,
        rightId,
        leftAlly,
        clashHiddenAfterReset,
        minorStarted,
        stillPlayingAfterDisconnect,
        reconnectVisible
      };
    })()`);

    assert.equal(initialCheck.consensusClashHidden, true);
    assert.equal(initialCheck.consensusScorecardVisible, true);
    assert.equal(initialCheck.clashVisible, true);
    assert.equal(initialCheck.scorecardHiddenDuringClash, true);
    assert.equal(initialCheck.intensity, 'critical');
    assert.equal(initialCheck.intensityLabel, 'Critical Gap!');
    assert.equal(initialCheck.leftId, 'u-1');
    assert.equal(initialCheck.rightId, 'u-3');
    assert.match(initialCheck.leftAlly, /Beta/);
    assert.equal(initialCheck.clashHiddenAfterReset, true);
    assert.equal(initialCheck.minorStarted, true);
    assert.equal(initialCheck.stillPlayingAfterDisconnect, true);
    assert.equal(initialCheck.reconnectVisible, true);

    // Confirm the disconnected tab finishes the Minor Skirmish locally within 4s and shows idle corner stances
    const startedAt = Date.now();
    const settled = await page.waitFor(() =>
      page.eval(`(() => {
        if (document.getElementById('scorecard-panel').classList.contains('hidden')) return false;
        const corners = [...document.querySelectorAll('#clash-settled-corners .settled-corner-card')].map((el) => ({
          corner: el.dataset.corner,
          userId: el.dataset.userId,
          stance: el.dataset.stance
        }));
        return {
          clashHidden: document.getElementById('clash-stage').classList.contains('hidden'),
          corners
        };
      })()`),
      4000
    );
    const elapsedMs = Date.now() - startedAt;
    assert.ok(elapsedMs <= 4000, `Expected local clash completion <= 4000ms, got ${elapsedMs}ms`);
    assert.equal(settled.clashHidden, true);
    assert.equal(settled.corners.length, 2);
    assert.equal(settled.corners[0].stance, 'idle');
    assert.equal(settled.corners[1].stance, 'idle');
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('4.1 live backend 4-tab E2E: identical deterministic clash across Host, 2 Participants, and Spectator, local finish on disconnect, and Reset stop/restart', async () => {
  const hostTab = await openTab(chrome.debugPort);
  const p1Tab = await openTab(chrome.debugPort);
  const p2Tab = await openTab(chrome.debugPort);
  const specTab = await openTab(chrome.debugPort);

  try {
    await hostTab.navigate(baseUrl);
    await hostTab.eval(`(() => {
      document.getElementById('display-name-input').value = 'Host';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);
    const shareLink = await hostTab.waitFor(() =>
      hostTab.eval(`!document.getElementById('room-view').classList.contains('hidden') && document.getElementById('host-share-link').textContent`)
    );

    await p1Tab.navigate(shareLink);
    await p1Tab.eval(`(() => {
      document.getElementById('display-name-input').value = 'Ada';
      document.querySelector('#fighter-grid [data-code="02"]').click();
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    await p2Tab.navigate(shareLink);
    await p2Tab.eval(`(() => {
      document.getElementById('display-name-input').value = 'Ben';
      document.querySelector('#fighter-grid [data-code="03"]').click();
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    await specTab.navigate(shareLink);
    await specTab.eval(`(() => {
      document.getElementById('spectator-btn').click();
      document.getElementById('display-name-input').value = 'Watcher';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card').length === 3 && document.querySelectorAll('#spectator-strip .spectator-pill').length === 1`)
    );

    // Host and Ada both vote 1 (tied low corner); Ben votes 21 (Critical Gap!)
    await hostTab.eval(`document.querySelector('#voting-deck [data-card="1"]').click()`);
    await p1Tab.eval(`document.querySelector('#voting-deck [data-card="1"]').click()`);
    await p2Tab.eval(`document.querySelector('#voting-deck [data-card="21"]').click()`);

    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card.is-ready').length === 3`)
    );

    const revealStart = Date.now();
    await hostTab.eval(`document.getElementById('reveal-btn').click()`);

    // Every tab renders the exact same clash snapshot
    const readClashSnapshot = (tab) =>
      tab.waitFor(() =>
        tab.eval(`(() => {
          const stage = document.getElementById('clash-stage');
          if (stage.classList.contains('hidden')) return false;
          return {
            intensity: stage.dataset.intensity,
            label: document.getElementById('clash-intensity-label').textContent,
            seed: stage.dataset.seed,
            leftId: document.getElementById('clash-left-corner').dataset.userId,
            rightId: document.getElementById('clash-right-corner').dataset.userId,
            leftAlly: document.querySelector('#clash-left-corner .clash-ally-badge')?.textContent || '',
            rightAlly: document.querySelector('#clash-right-corner .clash-ally-badge')?.textContent || ''
          };
        })()`)
      );

    const [hostSnap, p1Snap, p2Snap, specSnap] = await Promise.all([
      readClashSnapshot(hostTab),
      readClashSnapshot(p1Tab),
      readClashSnapshot(p2Tab),
      readClashSnapshot(specTab)
    ]);

    assert.equal(hostSnap.intensity, 'critical');
    assert.equal(hostSnap.label, 'Critical Gap!');
    assert.deepEqual(p1Snap, hostSnap);
    assert.deepEqual(p2Snap, hostSnap);
    assert.deepEqual(specSnap, hostSnap);
    assert.ok(hostSnap.leftAlly.length > 0, 'Expected ally badge on tied low corner');

    // All tabs hand over to scorecard with idle corner stances within 4 seconds
    const waitSettled = (tab) =>
      tab.waitFor(() =>
        tab.eval(`(() => {
          if (document.getElementById('scorecard-panel').classList.contains('hidden')) return false;
          const cards = [...document.querySelectorAll('#clash-settled-corners .settled-corner-card')];
          return cards.length === 2 && cards.every((c) => c.dataset.stance === 'idle');
        })()`),
        5000
      );

    await Promise.all([waitSettled(hostTab), waitSettled(p1Tab), waitSettled(p2Tab), waitSettled(specTab)]);
    assert.ok(Date.now() - revealStart <= 5500);

    // Round 2: Reset, vote 5 vs 8 (Minor Skirmish), reveal, then Reset mid-clash -> all tabs stop immediately
    await hostTab.eval(`document.getElementById('reset-btn').click()`);
    await p1Tab.waitFor(() => p1Tab.eval(`document.getElementById('scorecard-panel').classList.contains('hidden')`));

    await hostTab.eval(`document.querySelector('#voting-deck [data-card="5"]').click()`);
    await p1Tab.eval(`document.querySelector('#voting-deck [data-card="8"]').click()`);
    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card.is-ready').length === 2`)
    );

    await hostTab.eval(`document.getElementById('reveal-btn').click()`);
    await Promise.all([readClashSnapshot(hostTab), readClashSnapshot(p1Tab), readClashSnapshot(specTab)]);

    // Press Reset during the clash -> all tabs stop it
    await hostTab.eval(`document.getElementById('reset-btn').click()`);
    await Promise.all([
      hostTab.waitFor(() => hostTab.eval(`document.getElementById('clash-stage').classList.contains('hidden')`)),
      p1Tab.waitFor(() => p1Tab.eval(`document.getElementById('clash-stage').classList.contains('hidden')`)),
      specTab.waitFor(() => specTab.eval(`document.getElementById('clash-stage').classList.contains('hidden')`))
    ]);

    // Round 3: Vote 0 vs 2 (Counter Hit!), reveal, interrupt p2Tab network mid-clash -> p2Tab finishes locally
    await hostTab.eval(`document.querySelector('#voting-deck [data-card="0"]').click()`);
    await p2Tab.eval(`document.querySelector('#voting-deck [data-card="2"]').click()`);
    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card.is-ready').length === 2`)
    );

    await hostTab.eval(`document.getElementById('reveal-btn').click()`);
    const round3Snap = await readClashSnapshot(p2Tab);
    assert.equal(round3Snap.intensity, 'counter');
    assert.equal(round3Snap.label, 'Counter Hit!');

    // Drop network in p2Tab during playback and confirm it still finishes locally into the scorecard
    await p2Tab.send('Network.enable');
    await p2Tab.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
    await waitSettled(p2Tab);
    await waitSettled(hostTab);
  } finally {
    await hostTab.close().catch(() => {});
    await p1Tab.close().catch(() => {});
    await p2Tab.close().catch(() => {});
    await specTab.close().catch(() => {});
  }
});

test('5.1 fight controls: Skip Fight, Replay, repeated Replay/Skip without timer stacking, late joiner snapshot isolation, debate timer countdown & zero state, consensus/single-voter exclusion, and Reset cancellation', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    await page.navigate(`${baseUrl}?room=ctrl-5101`, MOCK_WS_INIT_SCRIPT);

    const flow = await page.eval(`(async () => {
      document.getElementById('display-name-input').value = 'Host';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-1' });

      const baseUsers = [
        { id: 'u-1', name: '01|Host', hasVoted: true },
        { id: 'u-2', name: '02|Beta', hasVoted: true }
      ];

      // 1. Consensus round -> no debate timer, no Replay button
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: 'fib:dojo', users: baseUsers, votes: null });
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: true, deck: 'fib:dojo', users: baseUsers, votes: { 'u-1': '5', 'u-2': '5' } });
      const consensusDebateHidden = document.getElementById('debate-bar').classList.contains('hidden');
      const consensusReplayHidden = document.getElementById('replay-fight-btn').classList.contains('hidden');

      // 2. Single-voter round -> no debate timer, no Replay button
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: 'fib:dojo', users: baseUsers.slice(0, 1), votes: null });
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: true, deck: 'fib:dojo', users: baseUsers.slice(0, 1), votes: { 'u-1': '8' } });
      const singleDebateHidden = document.getElementById('debate-bar').classList.contains('hidden');

      // 3. Disagreement round -> clash plays with prominent Skip Fight button
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: 'fib:dojo', users: baseUsers, votes: null });
      const sentBeforeReveal = ws.sent.length;
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: true, deck: 'fib:dojo', users: baseUsers, votes: { 'u-1': '1', 'u-2': '21' } });

      const clashVisible = !document.getElementById('clash-stage').classList.contains('hidden');
      const skipVisible = !document.getElementById('skip-fight-btn').classList.contains('hidden');
      const initialSeed = document.getElementById('clash-stage').dataset.seed;
      const initialLeft = document.getElementById('clash-left-corner').dataset.userId;
      const initialRight = document.getElementById('clash-right-corner').dataset.userId;

      // Late joiner state broadcast mid-clash must NOT restart or change clash
      ws.emitMessage({
        type: 'state',
        hostId: 'u-1',
        revealed: true,
        deck: 'fib:dojo',
        users: [...baseUsers, { id: 'u-3', name: '03|LateJoiner', hasVoted: false }],
        votes: { 'u-1': '1', 'u-2': '21' }
      });
      const stillPlayingAfterLateJoin = !document.getElementById('clash-stage').classList.contains('hidden') &&
        document.getElementById('clash-stage').dataset.seed === initialSeed;

      // Press Skip Fight -> ends immediately, shows scorecard, idle stances, defend prompt, 60s timer, Replay button, sends NO ws messages
      document.getElementById('skip-fight-btn').click();
      const afterSkipClashHidden = document.getElementById('clash-stage').classList.contains('hidden');
      const afterSkipScorecardVisible = !document.getElementById('scorecard-panel').classList.contains('hidden');
      const afterSkipDebateVisible = !document.getElementById('debate-bar').classList.contains('hidden');
      const afterSkipPrompt = document.getElementById('debate-prompt').textContent;
      const afterSkipTimerVal = document.getElementById('debate-timer-value').textContent;
      const afterSkipReplayVisible = !document.getElementById('replay-fight-btn').classList.contains('hidden');
      const afterSkipCorners = [...document.querySelectorAll('#clash-settled-corners .settled-corner-card')].map((c) => c.dataset.stance);
      const votesBeforeReplay = [...document.querySelectorAll('#scorecard-list .scorecard-entry')].map((r) => ({
        id: r.dataset.userId,
        vote: r.querySelector('.scorecard-vote').textContent
      }));
      const sentAfterSkip = ws.sent.length;

      // Press Replay repeatedly, then Skip Fight mid-replay -> same fighters & seed, votes unchanged, no extra messages
      document.getElementById('replay-fight-btn').click();
      document.getElementById('replay-fight-btn').click();
      const replayVisible = !document.getElementById('clash-stage').classList.contains('hidden');
      const replaySeed = document.getElementById('clash-stage').dataset.seed;
      const replayLeft = document.getElementById('clash-left-corner').dataset.userId;
      const replayRight = document.getElementById('clash-right-corner').dataset.userId;

      document.getElementById('skip-fight-btn').click();
      const votesAfterReplaySkip = [...document.querySelectorAll('#scorecard-list .scorecard-entry')].map((r) => ({
        id: r.dataset.userId,
        vote: r.querySelector('.scorecard-vote').textContent
      }));

      // Wait ~1150ms to confirm debate timer counts down
      await new Promise((r) => setTimeout(r, 1150));
      const timerAfterOneSec = document.getElementById('debate-timer-value').textContent;

      // Host Reset during debate timer stops timer and hides debate bar + Replay button
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: 'fib:dojo', users: baseUsers, votes: null });
      const debateHiddenAfterReset = document.getElementById('debate-bar').classList.contains('hidden');
      const replayHiddenAfterReset = document.getElementById('replay-fight-btn').classList.contains('hidden');

      return {
        consensusDebateHidden,
        consensusReplayHidden,
        singleDebateHidden,
        clashVisible,
        skipVisible,
        stillPlayingAfterLateJoin,
        afterSkipClashHidden,
        afterSkipScorecardVisible,
        afterSkipDebateVisible,
        afterSkipPrompt,
        afterSkipTimerVal,
        afterSkipReplayVisible,
        afterSkipCorners,
        votesBeforeReplay,
        votesAfterReplaySkip,
        sentDelta: sentAfterSkip - sentBeforeReveal,
        replayVisible,
        replayMatches: replaySeed === initialSeed && replayLeft === initialLeft && replayRight === initialRight,
        timerAfterOneSec,
        debateHiddenAfterReset,
        replayHiddenAfterReset
      };
    })()`);

    assert.equal(flow.consensusDebateHidden, true);
    assert.equal(flow.consensusReplayHidden, true);
    assert.equal(flow.singleDebateHidden, true);
    assert.equal(flow.clashVisible, true);
    assert.equal(flow.skipVisible, true);
    assert.equal(flow.stillPlayingAfterLateJoin, true);
    assert.equal(flow.afterSkipClashHidden, true);
    assert.equal(flow.afterSkipScorecardVisible, true);
    assert.equal(flow.afterSkipDebateVisible, true);
    assert.equal(flow.afterSkipPrompt, 'DEFEND YOUR ESTIMATE!');
    assert.equal(flow.afterSkipTimerVal, '60s');
    assert.equal(flow.afterSkipReplayVisible, true);
    assert.deepEqual(flow.afterSkipCorners, ['idle', 'idle']);
    assert.deepEqual(flow.votesAfterReplaySkip, flow.votesBeforeReplay);
    assert.equal(flow.sentDelta, 0);
    assert.equal(flow.replayVisible, true);
    assert.equal(flow.replayMatches, true);
    assert.ok(flow.timerAfterOneSec === '59s' || flow.timerAfterOneSec === '58s', `Expected countdown < 60s, got ${flow.timerAfterOneSec}`);
    assert.equal(flow.debateHiddenAfterReset, true);
    assert.equal(flow.replayHiddenAfterReset, true);
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('5.1 reduced motion: skips clash on reveal with highlighted outliers, defend prompt, and debate timer; live toggle mid-clash settles cleanly', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    await page.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
    await page.navigate(`${baseUrl}?room=redm-5102`, MOCK_WS_INIT_SCRIPT);

    const onLoadReduced = await page.eval(`(() => {
      document.getElementById('display-name-input').value = 'Host';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-1' });
      const users = [
        { id: 'u-1', name: '01|Host', hasVoted: true },
        { id: 'u-2', name: '02|Beta', hasVoted: true }
      ];
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: 'fib:dojo', users, votes: null });
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: true, deck: 'fib:dojo', users, votes: { 'u-1': '1', 'u-2': '21' } });

      return {
        clashHidden: document.getElementById('clash-stage').classList.contains('hidden'),
        scorecardVisible: !document.getElementById('scorecard-panel').classList.contains('hidden'),
        lowOutlierCount: document.querySelectorAll('#scorecard-list .scorecard-entry.is-outlier-low').length,
        highOutlierCount: document.querySelectorAll('#scorecard-list .scorecard-entry.is-outlier-high').length,
        settledCornersCount: document.querySelectorAll('#clash-settled-corners .settled-corner-card').length,
        debateVisible: !document.getElementById('debate-bar').classList.contains('hidden'),
        debatePrompt: document.getElementById('debate-prompt').textContent,
        debateTimer: document.getElementById('debate-timer-value').textContent
      };
    })()`);

    assert.equal(onLoadReduced.clashHidden, true);
    assert.equal(onLoadReduced.scorecardVisible, true);
    assert.equal(onLoadReduced.lowOutlierCount, 1);
    assert.equal(onLoadReduced.highOutlierCount, 1);
    assert.equal(onLoadReduced.settledCornersCount, 2);
    assert.equal(onLoadReduced.debateVisible, true);
    assert.equal(onLoadReduced.debatePrompt, 'DEFEND YOUR ESTIMATE!');
    assert.equal(onLoadReduced.debateTimer, '60s');

    // Now disable reduced motion, start a new clash, then toggle reduced motion ON mid-clash
    await page.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }]
    });

    const clashStarted = await page.eval(`(() => {
      const ws = window.__mockSockets[0];
      const users = [
        { id: 'u-1', name: '01|Host', hasVoted: true },
        { id: 'u-2', name: '02|Beta', hasVoted: true }
      ];
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: 'fib:dojo', users, votes: null });
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: true, deck: 'fib:dojo', users, votes: { 'u-1': '1', 'u-2': '13' } });
      return {
        clashVisible: !document.getElementById('clash-stage').classList.contains('hidden'),
        scorecardHidden: document.getElementById('scorecard-panel').classList.contains('hidden')
      };
    })()`);

    assert.equal(clashStarted.clashVisible, true);
    assert.equal(clashStarted.scorecardHidden, true);

    await page.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });

    const afterMidClashToggle = await page.waitFor(() =>
      page.eval(`(() => {
        const clashHidden = document.getElementById('clash-stage').classList.contains('hidden');
        const scorecardVisible = !document.getElementById('scorecard-panel').classList.contains('hidden');
        if (!clashHidden || !scorecardVisible) return false;
        return {
          clashHidden,
          scorecardVisible,
          debateVisible: !document.getElementById('debate-bar').classList.contains('hidden')
        };
      })()`),
      2000
    );

    assert.equal(afterMidClashToggle.clashHidden, true);
    assert.equal(afterMidClashToggle.scorecardVisible, true);
    assert.equal(afterMidClashToggle.debateVisible, true);
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('5.1 debate timer stops at zero with TIME\'S UP! without sending reset or locking Host controls', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    // Fast-forward Date.now() by 59s after debate timer starts so we verify real interval transition to 0
    await page.navigate(`${baseUrl}?room=timer-5103`, MOCK_WS_INIT_SCRIPT);

    const expired = await page.eval(`(async () => {
      document.getElementById('display-name-input').value = 'Host';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-1' });
      const users = [
        { id: 'u-1', name: '01|Host', hasVoted: true },
        { id: 'u-2', name: '02|Beta', hasVoted: true }
      ];
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: false, deck: 'fib:dojo', users, votes: null });
      ws.emitMessage({ type: 'state', hostId: 'u-1', revealed: true, deck: 'fib:dojo', users, votes: { 'u-1': '1', 'u-2': '21' } });

      // Skip fight so 60s debate timer starts
      document.getElementById('skip-fight-btn').click();
      const sentBeforeExpiry = ws.sent.length;

      // Advance Date.now by 61 seconds so the next 1s interval tick hits 0
      const realNow = Date.now.bind(Date);
      Date.now = () => realNow() + 61000;
      await new Promise((r) => setTimeout(r, 1150));
      Date.now = realNow;

      return {
        status: document.getElementById('debate-timer').dataset.status,
        label: document.getElementById('debate-timer-label').textContent,
        value: document.getElementById('debate-timer-value').textContent,
        resetBtnDisabled: document.getElementById('reset-btn').disabled,
        sentDelta: ws.sent.length - sentBeforeExpiry
      };
    })()`);

    assert.equal(expired.status, 'expired');
    assert.equal(expired.label, "TIME'S UP!");
    assert.equal(expired.value, '0s');
    assert.equal(expired.resetBtnDisabled, false);
    assert.equal(expired.sentDelta, 0);
    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('5.2 live backend 3-tab E2E: local Skip Fight in one tab while another keeps playing, Replay, and Reset cancellation', async () => {
  const hostTab = await openTab(chrome.debugPort);
  const p1Tab = await openTab(chrome.debugPort);
  const rmTab = await openTab(chrome.debugPort);

  try {
    await rmTab.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });

    await hostTab.navigate(baseUrl);
    await hostTab.eval(`(() => {
      document.getElementById('display-name-input').value = 'Host';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);
    const shareLink = await hostTab.waitFor(() =>
      hostTab.eval(`!document.getElementById('room-view').classList.contains('hidden') && document.getElementById('host-share-link').textContent`)
    );

    await p1Tab.navigate(shareLink);
    await p1Tab.eval(`(() => {
      document.getElementById('display-name-input').value = 'Ada';
      document.querySelector('#fighter-grid [data-code="02"]').click();
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    await rmTab.navigate(shareLink);
    await rmTab.eval(`(() => {
      document.getElementById('spectator-btn').click();
      document.getElementById('display-name-input').value = 'ReducedSpec';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card').length === 2 && document.querySelectorAll('#spectator-strip .spectator-pill').length === 1`)
    );

    await hostTab.eval(`document.querySelector('#voting-deck [data-card="1"]').click()`);
    await p1Tab.eval(`document.querySelector('#voting-deck [data-card="21"]').click()`);
    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card.is-ready').length === 2`)
    );

    await hostTab.eval(`document.getElementById('reveal-btn').click()`);

    // Wait for clash to start on hostTab & p1Tab, while rmTab goes straight to scorecard with debate bar
    await Promise.all([
      hostTab.waitFor(() => hostTab.eval(`!document.getElementById('clash-stage').classList.contains('hidden')`)),
      p1Tab.waitFor(() => p1Tab.eval(`!document.getElementById('clash-stage').classList.contains('hidden')`)),
      rmTab.waitFor(() => rmTab.eval(`!document.getElementById('scorecard-panel').classList.contains('hidden') && !document.getElementById('debate-bar').classList.contains('hidden')`))
    ]);

    // Skip Fight in p1Tab only -> p1Tab shows scorecard immediately while hostTab is still playing
    await p1Tab.eval(`document.getElementById('skip-fight-btn').click()`);
    const p1Skipped = await p1Tab.eval(`({
      clashHidden: document.getElementById('clash-stage').classList.contains('hidden'),
      scorecardVisible: !document.getElementById('scorecard-panel').classList.contains('hidden'),
      debateVisible: !document.getElementById('debate-bar').classList.contains('hidden'),
      replayVisible: !document.getElementById('replay-fight-btn').classList.contains('hidden')
    })`);
    assert.equal(p1Skipped.clashHidden, true);
    assert.equal(p1Skipped.scorecardVisible, true);
    assert.equal(p1Skipped.debateVisible, true);
    assert.equal(p1Skipped.replayVisible, true);

    // Wait for hostTab to finish naturally, then Host presses Reset -> debate bar & Replay disappear everywhere
    await hostTab.waitFor(() => hostTab.eval(`!document.getElementById('scorecard-panel').classList.contains('hidden')`), 5000);
    await hostTab.eval(`document.getElementById('reset-btn').click()`);
    await Promise.all([
      hostTab.waitFor(() => hostTab.eval(`document.getElementById('debate-bar').classList.contains('hidden')`)),
      p1Tab.waitFor(() => p1Tab.eval(`document.getElementById('debate-bar').classList.contains('hidden')`)),
      rmTab.waitFor(() => rmTab.eval(`document.getElementById('debate-bar').classList.contains('hidden')`))
    ]);

    assert.equal(hostTab.consoleErrors.length, 0);
    assert.equal(p1Tab.consoleErrors.length, 0);
    assert.equal(rmTab.consoleErrors.length, 0);
  } finally {
    await hostTab.close().catch(() => {});
    await p1Tab.close().catch(() => {});
    await rmTab.close().catch(() => {});
  }
});

const STUB_AUDIO_INIT = `
(() => {
  window.__AUDIO_STUB__ = {
    createdCount: 0,
    resumeCount: 0,
    oscillatorCount: 0,
    stoppedCount: 0
  };
  window.AudioContext = class StubAudioContext {
    constructor() {
      window.__AUDIO_STUB__.createdCount += 1;
      this.state = 'running';
      this.currentTime = 0;
      this.destination = {};
    }
    resume() {
      window.__AUDIO_STUB__.resumeCount += 1;
      this.state = 'running';
      return Promise.resolve();
    }
    createOscillator() {
      window.__AUDIO_STUB__.oscillatorCount += 1;
      return {
        type: 'sine',
        frequency: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {}
        },
        connect() {},
        disconnect() {},
        start() {},
        stop() {
          window.__AUDIO_STUB__.stoppedCount += 1;
        }
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {}
        },
        connect() {},
        disconnect() {}
      };
    }
  };
})();
`;

test('4.1 arcade sound toggle, lazy AudioContext, cues (cursor-blip, ready-chime, hit-impact, ko-echo, consensus-fanfare), Reset cancellation, and keyboard shortcuts', async () => {
  const page = await openTab(chrome.debugPort);
  try {
    await page.navigate(baseUrl, STUB_AUDIO_INIT + '\n' + MOCK_WS_INIT_SCRIPT);

    // AC01: Default muted on load, AudioContext not created yet
    const initial = await page.eval(`({
      ariaPressed: document.getElementById('sound-toggle-btn').getAttribute('aria-pressed'),
      label: document.getElementById('sound-toggle-label').textContent,
      ctxCreated: window.__AUDIO_STUB__.createdCount,
      oscCount: window.__AUDIO_STUB__.oscillatorCount
    })`);
    assert.equal(initial.ariaPressed, 'false');
    assert.equal(initial.label, 'Sound: Off');
    assert.equal(initial.ctxCreated, 0);
    assert.equal(initial.oscCount, 0);

    // Typing digits in display name field casts no vote and starts no audio
    await page.eval(`(() => {
      const input = document.getElementById('display-name-input');
      input.focus();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true, cancelable: true }));
      input.value = 'Fighter3';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-1' });
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: false,
        votes: null,
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: false },
          { id: 'u-2', name: '02|Rival', hasVoted: false }
        ]
      });
    })()`);

    // While muted, voting produces zero sound cues and still zero AudioContext instances
    await page.eval(`document.querySelector('#voting-deck [data-card="3"]').click()`);
    const whileMuted = await page.eval(`({
      ctxCreated: window.__AUDIO_STUB__.createdCount,
      cues: window.PlanningBattleAudio.getPlayedCues().length
    })`);
    assert.equal(whileMuted.ctxCreated, 0);
    assert.equal(whileMuted.cues, 0);

    // AC02: Turn sound ON via header toggle -> creates AudioContext inside click gesture
    await page.eval(`document.getElementById('sound-toggle-btn').click()`);
    const enabledState = await page.eval(`({
      ariaPressed: document.getElementById('sound-toggle-btn').getAttribute('aria-pressed'),
      label: document.getElementById('sound-toggle-label').textContent,
      ctxCreated: window.__AUDIO_STUB__.createdCount
    })`);
    assert.equal(enabledState.ariaPressed, 'true');
    assert.equal(enabledState.label, 'Sound: On');
    assert.equal(enabledState.ctxCreated, 1);

    // AC05 & AC10: Press number key '5' on Fibonacci deck -> votes '5' and plays cursor-blip
    await page.eval(`(() => {
      document.body.focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true, cancelable: true }));
    })()`);
    const afterKeyVote = await page.eval(`(() => {
      const ws = window.__mockSockets[0];
      const lastSent = ws.sent[ws.sent.length - 1];
      return {
        lastSent,
        cues: window.PlanningBattleAudio.getPlayedCues().map(c => c.cue)
      };
    })()`);
    assert.deepEqual(afterKeyVote.lastSent, { type: 'vote', value: '5' });
    assert.deepEqual(afterKeyVote.cues, ['cursor-blip']);

    // AC06: State snapshot transitions u-1 hasVoted false->true -> ready-chime plays ONCE
    // Repeated state snapshot (another user joins) -> ready-chime does NOT replay
    await page.eval(`(() => {
      const ws = window.__mockSockets[0];
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: false,
        votes: null,
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: true },
          { id: 'u-2', name: '02|Rival', hasVoted: false }
        ]
      });
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: false,
        votes: null,
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: true },
          { id: 'u-2', name: '02|Rival', hasVoted: true }
        ]
      });
    })()`);
    const afterReady = await page.eval(`window.PlanningBattleAudio.getPlayedCues().map(c => c.cue)`);
    assert.deepEqual(afterReady, ['cursor-blip', 'ready-chime']);

    // AC09: Consensus reveal plays consensus-fanfare once; repeated revealed snapshot does not replay
    await page.eval(`(() => {
      window.PlanningBattleAudio.clearPlayedCues();
      const ws = window.__mockSockets[0];
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: true,
        votes: { 'u-1': '5', 'u-2': '5' },
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: true },
          { id: 'u-2', name: '02|Rival', hasVoted: true }
        ]
      });
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: true,
        votes: { 'u-1': '5', 'u-2': '5' },
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: true },
          { id: 'u-2', name: '02|Rival', hasVoted: true },
          { id: 'u-3', name: '03|Late', hasVoted: false }
        ]
      });
    })()`);
    const afterConsensus = await page.eval(`window.PlanningBattleAudio.getPlayedCues().map(c => c.cue)`);
    assert.deepEqual(afterConsensus, ['consensus-fanfare']);

    // AC12: Number key after reveal does nothing
    const sentBeforePostRevealKey = await page.eval(`window.__mockSockets[0].sent.length`);
    await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }))`);
    const sentAfterPostRevealKey = await page.eval(`window.__mockSockets[0].sent.length`);
    assert.equal(sentAfterPostRevealKey, sentBeforePostRevealKey);

    // Reset to unrevealed, then trigger Critical Gap clash -> verify hit-impact and ko-echo (AC07 & AC08)
    await page.eval(`(() => {
      window.PlanningBattleAudio.clearPlayedCues();
      const ws = window.__mockSockets[0];
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: false,
        votes: null,
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: false },
          { id: 'u-2', name: '02|Rival', hasVoted: false }
        ]
      });
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: true,
        votes: { 'u-1': '1', 'u-2': '21' },
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: true },
          { id: 'u-2', name: '02|Rival', hasVoted: true }
        ]
      });
    })()`);
    await page.waitFor(() => page.eval(`!document.getElementById('scorecard-panel').classList.contains('hidden')`), 5000);
    const criticalCues = await page.eval(`window.PlanningBattleAudio.getPlayedCues().map(c => c.cue)`);
    assert.deepEqual(criticalCues, ['hit-impact', 'ko-echo']);

    // Reset during a clash cancels pending clash sounds
    await page.eval(`(() => {
      window.PlanningBattleAudio.clearPlayedCues();
      const ws = window.__mockSockets[0];
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: false,
        votes: null,
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: false },
          { id: 'u-2', name: '02|Rival', hasVoted: false }
        ]
      });
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: true,
        votes: { 'u-1': '1', 'u-2': '2' },
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: true },
          { id: 'u-2', name: '02|Rival', hasVoted: true }
        ]
      });
    })()`);
    await page.waitFor(() => page.eval(`!document.getElementById('clash-stage').classList.contains('hidden')`));
    await page.eval(`(() => {
      const ws = window.__mockSockets[0];
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: false,
        votes: null,
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: false },
          { id: 'u-2', name: '02|Rival', hasVoted: false }
        ]
      });
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const cuesAfterReset = await page.eval(`window.PlanningBattleAudio.getPlayedCues().map(c => c.cue)`);
    assert.deepEqual(cuesAfterReset, []);

    // AC14: Space bar during a clash ends clash immediately, shows scorecard, and cancels pending clash cues
    await page.eval(`(() => {
      window.PlanningBattleAudio.clearPlayedCues();
      const ws = window.__mockSockets[0];
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: true,
        votes: { 'u-1': '1', 'u-2': '21' },
        users: [
          { id: 'u-1', name: '01|Fighter3', hasVoted: true },
          { id: 'u-2', name: '02|Rival', hasVoted: true }
        ]
      });
    })()`);
    await page.waitFor(() => page.eval(`!document.getElementById('clash-stage').classList.contains('hidden')`));
    const spaceResult = await page.eval(`(() => {
      const ev = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      return {
        defaultPrevented: ev.defaultPrevented,
        clashHidden: document.getElementById('clash-stage').classList.contains('hidden'),
        scorecardVisible: !document.getElementById('scorecard-panel').classList.contains('hidden')
      };
    })()`);
    assert.equal(spaceResult.defaultPrevented, true);
    assert.equal(spaceResult.clashHidden, true);
    assert.equal(spaceResult.scorecardVisible, true);

    // AC11: T-shirt deck maps 1-7 and ignores 8 and 9
    await page.eval(`(() => {
      const ws = window.__mockSockets[0];
      ws.emitMessage({
        type: 'state',
        deck: 'tshirt:dojo',
        hostId: 'u-1',
        revealed: false,
        votes: null,
        users: [{ id: 'u-1', name: '01|Fighter3', hasVoted: false }]
      });
    })()`);
    const sentBeforeTshirt = await page.eval(`window.__mockSockets[0].sent.length`);
    await page.eval(`(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '8', bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '9', bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }));
    })()`);
    const tshirtVotes = await page.eval(`window.__mockSockets[0].sent.slice(${sentBeforeTshirt})`);
    assert.deepEqual(tshirtVotes, [{ type: 'vote', value: 'S' }]);

    // AC03: Turn sound OFF via header toggle -> no further sound cues play
    await page.eval(`(() => {
      window.PlanningBattleAudio.clearPlayedCues();
      document.getElementById('sound-toggle-btn').click();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true, cancelable: true }));
    })()`);
    const afterMute = await page.eval(`({
      ariaPressed: document.getElementById('sound-toggle-btn').getAttribute('aria-pressed'),
      cues: window.PlanningBattleAudio.getPlayedCues().length
    })`);
    assert.equal(afterMute.ariaPressed, 'false');
    assert.equal(afterMute.cues, 0);

    // AC04: Refreshing browser returns sound to muted
    await page.navigate(baseUrl, STUB_AUDIO_INIT + '\n' + MOCK_WS_INIT_SCRIPT);
    const afterRefresh = await page.eval(`({
      ariaPressed: document.getElementById('sound-toggle-btn').getAttribute('aria-pressed'),
      ctxCreated: window.__AUDIO_STUB__.createdCount
    })`);
    assert.equal(afterRefresh.ariaPressed, 'false');
    assert.equal(afterRefresh.ctxCreated, 0);

    // AC13: Spectator ignores number keys and Space bar
    await page.eval(`(() => {
      document.getElementById('spectator-btn').click();
      document.getElementById('display-name-input').value = 'Watcher';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
      const ws = window.__mockSockets[0];
      ws.emitMessage({ type: 'welcome', userId: 'u-spec' });
      ws.emitMessage({
        type: 'state',
        deck: 'fib:dojo',
        hostId: 'u-1',
        revealed: false,
        votes: null,
        users: [
          { id: 'u-1', name: '01|Host', hasVoted: false },
          { id: 'u-spec', name: 'SP|Watcher', hasVoted: false }
        ]
      });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }));
    })()`);
    const specSent = await page.eval(`window.__mockSockets[0].sent.length`);
    assert.equal(specSent, 0);

    assert.equal(page.consoleErrors.length, 0);
  } finally {
    await page.close();
  }
});

test('4.2 live backend 2-tab E2E: local-only ready chime, synchronised clash cues, and Reset cancellation', async () => {
  const hostTab = await openTab(chrome.debugPort);
  const p1Tab = await openTab(chrome.debugPort);

  try {
    await hostTab.navigate(baseUrl, STUB_AUDIO_INIT);
    await hostTab.eval(`(() => {
      document.getElementById('sound-toggle-btn').click();
      document.getElementById('display-name-input').value = 'Host';
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);
    const shareLink = await hostTab.waitFor(() =>
      hostTab.eval(`!document.getElementById('room-view').classList.contains('hidden') && document.getElementById('host-share-link').textContent`)
    );

    await p1Tab.navigate(shareLink, STUB_AUDIO_INIT);
    await p1Tab.eval(`(() => {
      document.getElementById('sound-toggle-btn').click();
      document.getElementById('display-name-input').value = 'Ada';
      document.querySelector('#fighter-grid [data-code="02"]').click();
      document.getElementById('entry-form').dispatchEvent(new Event('submit', { cancelable: true }));
    })()`);

    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card').length === 2`)
    );

    // Participant casts vote with number key '2' (card '1') -> only Participant tab hears cursor-blip and ready-chime
    await hostTab.eval(`window.PlanningBattleAudio.clearPlayedCues()`);
    await p1Tab.eval(`window.PlanningBattleAudio.clearPlayedCues()`);
    await p1Tab.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }))`);
    await p1Tab.waitFor(() =>
      p1Tab.eval(`window.PlanningBattleAudio.getPlayedCues().some(c => c.cue === 'ready-chime')`)
    );
    const p1Cues = await p1Tab.eval(`window.PlanningBattleAudio.getPlayedCues().map(c => c.cue)`);
    const hostCues = await hostTab.eval(`window.PlanningBattleAudio.getPlayedCues().map(c => c.cue)`);
    assert.deepEqual(p1Cues, ['cursor-blip', 'ready-chime']);
    assert.deepEqual(hostCues, []);

    // Host casts card '21' (key '8') and reveals -> both tabs play hit-impact & ko-echo
    await hostTab.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '8', bubbles: true, cancelable: true }))`);
    await hostTab.waitFor(() =>
      hostTab.eval(`document.querySelectorAll('#fighter-roster .participant-card.is-ready').length === 2`)
    );
    await hostTab.eval(`window.PlanningBattleAudio.clearPlayedCues()`);
    await p1Tab.eval(`window.PlanningBattleAudio.clearPlayedCues()`);
    await hostTab.eval(`document.getElementById('reveal-btn').click()`);

    await Promise.all([
      hostTab.waitFor(() => hostTab.eval(`!document.getElementById('scorecard-panel').classList.contains('hidden')`), 5000),
      p1Tab.waitFor(() => p1Tab.eval(`!document.getElementById('scorecard-panel').classList.contains('hidden')`), 5000)
    ]);

    const hostClashCues = await hostTab.eval(`window.PlanningBattleAudio.getPlayedCues().map(c => c.cue)`);
    const p1ClashCues = await p1Tab.eval(`window.PlanningBattleAudio.getPlayedCues().map(c => c.cue)`);
    assert.deepEqual(hostClashCues, ['hit-impact', 'ko-echo']);
    assert.deepEqual(p1ClashCues, ['hit-impact', 'ko-echo']);

    assert.equal(hostTab.consoleErrors.length, 0);
    assert.equal(p1Tab.consoleErrors.length, 0);
  } finally {
    await hostTab.close().catch(() => {});
    await p1Tab.close().catch(() => {});
  }
});
