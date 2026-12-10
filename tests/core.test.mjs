import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

const HTML_PATH = path.resolve(import.meta.dirname, '..', 'index.html');
const htmlSource = fs.readFileSync(HTML_PATH, 'utf8');

function loadCoreFromHtml() {
  const scriptMatches = [...htmlSource.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length === 1, 'Expected exactly one inline <script> tag in index.html');
  const scriptCode = scriptMatches[0][1];

  const sandbox = {
    URL,
    URLSearchParams,
    crypto: crypto.webcrypto,
    Math,
    Uint8Array
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(scriptCode, sandbox);
  return sandbox.PlanningBattleCore;
}

const core = loadCoreFromHtml();

test('1.1 single-file HTML has no external assets or frameworks and defines all stages and 7 inline-SVG fighters', () => {
  assert.doesNotMatch(htmlSource, /<script[^>]+src=/i);
  assert.doesNotMatch(htmlSource, /<link[^>]+href=/i);
  assert.doesNotMatch(htmlSource, /<img[^>]+src=/i);
  assert.doesNotMatch(htmlSource, /url\(\s*['"]?https?:/i);

  assert.match(htmlSource, /\[data-stage="dojo"\]/);
  assert.match(htmlSource, /\[data-stage="roof"\]/);
  assert.match(htmlSource, /\[data-stage="temple"\]/);

  assert.equal(core.FIGHTERS.length, 7);
  const codes = Array.from(core.FIGHTERS, (f) => f.code);
  assert.deepEqual(codes, ['01', '02', '03', '04', '05', '06', '07']);
  for (const fighter of core.FIGHTERS) {
    assert.ok(fighter.name.length > 0);
    assert.ok(fighter.move.length > 0);
    assert.ok(fighter.bio.length > 0);
    assert.ok(fighter.palette.primary && fighter.palette.secondary && fighter.palette.accent);
    assert.match(fighter.image, /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/);
    assert.match(fighter.svg, /^<svg[\s\S]*<\/svg>$/);
  }
  assert.match(core.SPECTATOR_SVG, /^<svg[\s\S]*<\/svg>$/);
});

test('1.2 display name validation and trimming handle blank, spaces, 28/29 chars, accents, emoji, |, and &', () => {
  assert.equal(core.validateDisplayName('').ok, false);
  assert.equal(core.validateDisplayName('     ').ok, false);
  assert.equal(core.validateDisplayName('\t \n ').ok, false);

  const exact28 = 'a'.repeat(28);
  const res28 = core.validateDisplayName(exact28);
  assert.equal(res28.ok, true);
  assert.equal(res28.trimmed, exact28);

  const over29 = 'a'.repeat(29);
  assert.equal(core.validateDisplayName(over29).ok, false);

  const padded = core.validateDisplayName('   Kasia Nowak   ');
  assert.equal(padded.ok, true);
  assert.equal(padded.trimmed, 'Kasia Nowak');

  for (const specialName of ['Łukasz Żółć', '🥊 Fighter', '01|Kasia', 'Tom & Jerry']) {
    const check = core.validateDisplayName(specialName);
    assert.equal(check.ok, true, `Expected "${specialName}" to be valid`);
    assert.equal(check.trimmed, specialName);
  }
});

test('1.2 identity prefix encoding stays within 32 chars and URL-encodes special characters intact', () => {
  const exact28 = 'x'.repeat(28);
  for (const code of ['01', '02', '03', '04', '05', '06', '07', 'SP']) {
    const encoded = core.encodeParticipantName(code, exact28);
    assert.equal(encoded, `${code}|${exact28}`);
    assert.ok(encoded.length <= 32, `Expected ${encoded.length} <= 32`);
  }

  for (const raw of ['Kasia Nowak', 'Łukasz Żółć', '🥊 Fighter', '01|Kasia', 'Tom & Jerry']) {
    const wsUrl = core.buildWebSocketUrl({
      roomId: 'xk29-4plm',
      roleCode: '02',
      displayName: raw,
      isCreate: false
    });
    const parsed = new URL(wsUrl);
    assert.equal(parsed.searchParams.get('name'), `02|${raw}`);
    assert.equal(parsed.searchParams.get('room'), 'xk29-4plm');
    assert.equal(parsed.searchParams.has('deck'), false);
  }
});

test('1.2 identity prefix decoding strips exactly one valid prefix and falls back deterministically by userId', () => {
  for (const fighter of core.FIGHTERS) {
    const decoded = core.decodeParticipantIdentity(`${fighter.code}|Tomek`, 'user-1');
    assert.equal(decoded.role, 'fighter');
    assert.equal(decoded.code, fighter.code);
    assert.equal(decoded.displayName, 'Tomek');
    assert.equal(decoded.isPrefixed, true);
  }

  const sp = core.decodeParticipantIdentity('SP|Marek', 'user-2');
  assert.equal(sp.role, 'spectator');
  assert.equal(sp.code, 'SP');
  assert.equal(sp.fighter, null);
  assert.equal(sp.displayName, 'Marek');

  // User typed "01|Kasia" while selecting fighter "02"
  const nested = core.decodeParticipantIdentity('02|01|Kasia', 'user-3');
  assert.equal(nested.role, 'fighter');
  assert.equal(nested.code, '02');
  assert.equal(nested.displayName, '01|Kasia');

  // Unprefixed name maps deterministically by userId
  const fallbackA1 = core.decodeParticipantIdentity('PlainAlice', 'user-abc123');
  const fallbackA2 = core.decodeParticipantIdentity('PlainAlice', 'user-abc123');
  assert.equal(fallbackA1.role, 'fighter');
  assert.equal(fallbackA1.isPrefixed, false);
  assert.equal(fallbackA1.displayName, 'PlainAlice');
  assert.equal(fallbackA1.code, fallbackA2.code);
  assert.ok(['01', '02', '03', '04', '05', '06', '07'].includes(fallbackA1.code));
});

test('1.3 room code generation and validation enforce backend format', () => {
  const generated = new Set();
  for (let i = 0; i < 20; i += 1) {
    const code = core.generateRoomCode();
    assert.equal(core.validateRoomCode(code).ok, true, `Generated invalid code: ${code}`);
    assert.ok(code.length <= 128);
    generated.add(code);
  }
  assert.equal(generated.size, 20, 'Generated codes should be random and distinct');

  assert.equal(core.validateRoomCode('xk29-4plm').ok, true);
  assert.equal(core.validateRoomCode('  xk29-4plm  ').normalized, 'xk29-4plm');
  assert.equal(core.validateRoomCode('abcd1234').ok, true);
  assert.equal(core.validateRoomCode('aaaa-bbbb-cccc').ok, true);

  assert.equal(core.validateRoomCode('').ok, false);
  assert.equal(core.validateRoomCode('abc').ok, false); // < 4 chars
  assert.equal(core.validateRoomCode('ab-1234').ok, false); // segment < 4 chars
  assert.equal(core.validateRoomCode('abcd-123').ok, false); // segment < 4 chars
  assert.equal(core.validateRoomCode('abcd--efgh').ok, false); // consecutive dashes
  assert.equal(core.validateRoomCode('-abcd-efgh').ok, false);
  assert.equal(core.validateRoomCode('abcd-efgh-').ok, false);
  assert.equal(core.validateRoomCode('ABCD-1234').ok, false); // uppercase
  assert.equal(core.validateRoomCode('a'.repeat(33)).ok, false); // segment > 32
  assert.equal(core.validateRoomCode(`${'a'.repeat(32)}-${'b'.repeat(32)}-${'c'.repeat(32)}-${'d'.repeat(32)}`).ok, false); // > 128
});

test('1.3 deck and stage encoding/parsing and shareable URL handling cover all 6 combinations', () => {
  const combos = [
    ['fib', 'dojo', 'Fibonacci', 'Neon Dojo'],
    ['fib', 'roof', 'Fibonacci', 'Rooftop Server Rack'],
    ['fib', 'temple', 'Fibonacci', 'Monolith Temple'],
    ['tshirt', 'dojo', 'T-Shirt Sizes', 'Neon Dojo'],
    ['tshirt', 'roof', 'T-Shirt Sizes', 'Rooftop Server Rack'],
    ['tshirt', 'temple', 'T-Shirt Sizes', 'Monolith Temple']
  ];

  for (const [deck, stage, deckLabel, stageLabel] of combos) {
    const encoded = core.encodeDeckStage(deck, stage);
    assert.equal(encoded, `${deck}:${stage}`);
    const parsed = core.parseDeckStage(encoded);
    assert.equal(parsed.deck, deck);
    assert.equal(parsed.stage, stage);
    assert.equal(parsed.deckLabel, deckLabel);
    assert.equal(parsed.stageLabel, stageLabel);

    const createUrl = new URL(core.buildWebSocketUrl({
      roomId: 'xk29-4plm',
      roleCode: '01',
      displayName: 'Host',
      isCreate: true,
      deck,
      stage
    }));
    assert.equal(createUrl.searchParams.get('deck'), `${deck}:${stage}`);
  }

  const fallback = core.parseDeckStage('');
  assert.equal(fallback.deck, 'fib');
  assert.equal(fallback.stage, 'dojo');

  const shareUrl = core.buildShareableUrl('https://org.github.io/planning-battle/index.html?old=1#top', 'xk29-4plm');
  assert.equal(shareUrl, 'https://org.github.io/planning-battle/index.html?room=xk29-4plm');
  assert.equal(core.readRoomCodeFromUrl(new URL(shareUrl).search), 'xk29-4plm');
  assert.equal(core.readRoomCodeFromUrl(''), '');
});

test('1.1 rankVoteValue ranks Fibonacci and T-shirt cards and excludes special or invalid cards', () => {
  assert.equal(core.rankVoteValue('fib', '0'), 0);
  assert.equal(core.rankVoteValue('fib', '1'), 1);
  assert.equal(core.rankVoteValue('fib', '21'), 21);
  assert.equal(core.rankVoteValue('fib', '?'), null);
  assert.equal(core.rankVoteValue('fib', '☕'), null);
  assert.equal(core.rankVoteValue('fib', 'XS'), null);
  assert.equal(core.rankVoteValue('fib', ''), null);

  assert.equal(core.rankVoteValue('tshirt', 'XS'), 0);
  assert.equal(core.rankVoteValue('tshirt', 'S'), 1);
  assert.equal(core.rankVoteValue('tshirt', 'M'), 2);
  assert.equal(core.rankVoteValue('tshirt', 'L'), 3);
  assert.equal(core.rankVoteValue('tshirt', 'XL'), 4);
  assert.equal(core.rankVoteValue('tshirt', '?'), null);
  assert.equal(core.rankVoteValue('tshirt', '☕'), null);
  assert.equal(core.rankVoteValue('tshirt', '5'), null);
});

test('1.1 formatStatistic formats to at most two decimal places without trailing zeros', () => {
  assert.equal(core.formatStatistic(7), '7');
  assert.equal(core.formatStatistic(6.5), '6.5');
  assert.equal(core.formatStatistic(7.25), '7.25');
  assert.equal(core.formatStatistic(7.1), '7.1');
  assert.equal(core.formatStatistic(7.333333), '7.33');
  assert.equal(core.formatStatistic(-0), '0');
  assert.equal(core.formatStatistic(NaN), null);
});

test('1.1 computeScorecardSummary computes Fibonacci average, median, outliers, and excludes special cards', () => {
  const usersEven = [
    { id: 'u1', name: '01|Alice', hasVoted: true },
    { id: 'u2', name: '02|Bob', hasVoted: true },
    { id: 'u3', name: '03|Cara', hasVoted: true },
    { id: 'u4', name: '04|Dan', hasVoted: true }
  ];
  const evenSummary = core.computeScorecardSummary('fib', usersEven, {
    u1: '3',
    u2: '5',
    u3: '8',
    u4: '13'
  });
  assert.equal(evenSummary.showStats, true);
  assert.equal(evenSummary.average, '7.25');
  assert.equal(evenSummary.median, '6.5');
  assert.equal(evenSummary.lowOutlierId, 'u1');
  assert.equal(evenSummary.highOutlierId, 'u4');

  const specialSummary = core.computeScorecardSummary('fib', usersEven, {
    u1: '1',
    u2: '13',
    u3: '?',
    u4: '☕'
  });
  assert.equal(specialSummary.showStats, true);
  assert.equal(specialSummary.average, '7');
  assert.equal(specialSummary.median, '7');
  assert.equal(specialSummary.lowOutlierId, 'u1');
  assert.equal(specialSummary.highOutlierId, 'u2');
  assert.equal(specialSummary.entries.length, 4);
  assert.equal(specialSummary.entries.find((e) => e.id === 'u3').isLowOutlier, false);
  assert.equal(specialSummary.entries.find((e) => e.id === 'u4').isHighOutlier, false);
});

test('1.1 computeScorecardSummary breaks outlier ties by lexicographically smallest id and skips equal or single votes', () => {
  const users = [
    { id: 'user-b', name: '01|Alex', hasVoted: true },
    { id: 'user-a', name: '02|Alex', hasVoted: true },
    { id: 'user-d', name: '03|Sam', hasVoted: true },
    { id: 'user-c', name: '04|Pat', hasVoted: true }
  ];
  const tieSummary = core.computeScorecardSummary('fib', users, {
    'user-b': '1',
    'user-a': '1',
    'user-d': '5',
    'user-c': '5'
  });
  assert.equal(tieSummary.lowOutlierId, 'user-a');
  assert.equal(tieSummary.highOutlierId, 'user-c');
  assert.equal(tieSummary.entries.find((e) => e.id === 'user-b').isLowOutlier, false);
  assert.equal(tieSummary.entries.find((e) => e.id === 'user-d').isHighOutlier, false);

  const equalSummary = core.computeScorecardSummary('fib', users.slice(0, 2), {
    'user-b': '5',
    'user-a': '5'
  });
  assert.equal(equalSummary.lowOutlierId, null);
  assert.equal(equalSummary.highOutlierId, null);
  assert.equal(equalSummary.average, '5');
  assert.equal(equalSummary.median, '5');

  const singleSummary = core.computeScorecardSummary('fib', users.slice(0, 1), {
    'user-b': '8'
  });
  assert.equal(singleSummary.lowOutlierId, null);
  assert.equal(singleSummary.highOutlierId, null);
  assert.equal(singleSummary.average, '8');
  assert.equal(singleSummary.median, '8');

  const onlySpecialSummary = core.computeScorecardSummary('fib', users.slice(0, 2), {
    'user-b': '?',
    'user-a': '☕'
  });
  assert.equal(onlySpecialSummary.lowOutlierId, null);
  assert.equal(onlySpecialSummary.highOutlierId, null);
  assert.equal(onlySpecialSummary.showStats, false);
  assert.equal(onlySpecialSummary.average, null);
  assert.equal(onlySpecialSummary.median, null);
});

test('1.1 computeScorecardSummary ranks T-shirt sizes by deck order and omits average and median', () => {
  const users = [
    { id: 'u1', name: '01|Alice', hasVoted: true },
    { id: 'u2', name: '02|Bob', hasVoted: true },
    { id: 'u3', name: '03|Cara', hasVoted: true },
    { id: 'u4', name: '04|Dan', hasVoted: true }
  ];
  const tshirtSummary = core.computeScorecardSummary('tshirt', users, {
    u1: 'S',
    u2: 'XL',
    u3: 'XS',
    u4: '?'
  });
  assert.equal(tshirtSummary.lowOutlierId, 'u3');
  assert.equal(tshirtSummary.highOutlierId, 'u2');
  assert.equal(tshirtSummary.showStats, false);
  assert.equal(tshirtSummary.average, null);
  assert.equal(tshirtSummary.median, null);
});

test('1.1 hasAnyVotes and canRevealRound gate Reveal on Host, connection, unrevealed state, and at least one vote', () => {
  const noVotesState = {
    revealed: false,
    users: [
      { id: 'u1', name: '01|Host', hasVoted: false },
      { id: 'u2', name: 'SP|Observer', hasVoted: false }
    ]
  };
  assert.equal(core.hasAnyVotes(noVotesState), false);
  assert.equal(core.canRevealRound(noVotesState, true, true), false);

  const votedState = {
    revealed: false,
    users: [
      { id: 'u1', name: '01|Host', hasVoted: true },
      { id: 'u2', name: 'SP|Observer', hasVoted: false }
    ]
  };
  assert.equal(core.hasAnyVotes(votedState), true);
  assert.equal(core.canRevealRound(votedState, true, true), true);
  assert.equal(core.canRevealRound(votedState, false, true), false);
  assert.equal(core.canRevealRound(votedState, true, false), false);
  assert.equal(core.canRevealRound({ ...votedState, revealed: true }, true, true), false);
});
