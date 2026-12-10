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
      this.readyState = 0;
      window.__mockSockets.push(this);
    }
    send() {}
    close() { this.readyState = 3; }
    emitMessage(obj) {
      if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) });
    }
    emitClose() {
      this.readyState = 3;
      if (this.onclose) this.onclose({});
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
