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

test('1.1 rankVotePosition ranks Fibonacci by deck index and T-shirt XS..XL as 0..4, trimming spaces and excluding specials', () => {
  const fibExpected = [
    ['0', 0], ['1', 1], ['2', 2], ['3', 3], ['5', 4], ['8', 5], ['13', 6], ['21', 7]
  ];
  for (const [card, pos] of fibExpected) {
    assert.equal(core.rankVotePosition('fib', card), pos);
    assert.equal(core.rankVotePosition('fib:dojo', `  ${card}  `), pos);
  }
  assert.equal(core.rankVotePosition('fib', '?'), null);
  assert.equal(core.rankVotePosition('fib', '☕'), null);
  assert.equal(core.rankVotePosition('fib', 'XS'), null);
  assert.equal(core.rankVotePosition('fib', '4'), null);

  const tshirtExpected = [['XS', 0], ['S', 1], ['M', 2], ['L', 3], ['XL', 4]];
  for (const [card, pos] of tshirtExpected) {
    assert.equal(core.rankVotePosition('tshirt', card), pos);
    assert.equal(core.rankVotePosition('tshirt:roof', ` ${card} `), pos);
  }
  assert.equal(core.rankVotePosition('tshirt', '?'), null);
  assert.equal(core.rankVotePosition('tshirt', '☕'), null);
  assert.equal(core.rankVotePosition('tshirt', '5'), null);
});

test('1.1 classifyRevealedRound classifies consensus, NO CONTEST, 1/2/4-step spreads, T-shirts, whitespace, and special cards', () => {
  const consensusFib = core.classifyRevealedRound('fib:dojo', { u1: ' 5 ', u2: '5' });
  assert.equal(consensusFib.outcome, 'consensus');
  assert.equal(consensusFib.spread, 0);
  assert.equal(consensusFib.estimateCount, 2);
  assert.equal(consensusFib.revealCallout, 'PERFECT!');
  assert.deepEqual(Array.from(consensusFib.specialReactions), []);

  const consensusWithSpecials = core.classifyRevealedRound('tshirt:temple', {
    u1: 'M',
    u2: '  M ',
    u3: ' ? ',
    u4: ' ☕ '
  });
  assert.equal(consensusWithSpecials.outcome, 'consensus');
  assert.equal(consensusWithSpecials.spread, 0);
  assert.equal(consensusWithSpecials.estimateCount, 2);
  assert.equal(consensusWithSpecials.revealCallout, 'PERFECT!');
  assert.deepEqual(Array.from(consensusWithSpecials.specialReactions), [
    'FOG OF WAR — NEEDS CLARIFICATION',
    'STAGE PAUSE — COFFEE BREAK'
  ]);

  const singleEstimate = core.classifyRevealedRound('fib:dojo', { u1: '8', u2: '?' });
  assert.equal(singleEstimate.outcome, 'no_contest');
  assert.equal(singleEstimate.estimateCount, 1);
  assert.equal(singleEstimate.spread, null);
  assert.equal(singleEstimate.revealCallout, 'NO CONTEST');
  assert.deepEqual(Array.from(singleEstimate.specialReactions), ['FOG OF WAR — NEEDS CLARIFICATION']);

  const spread1 = core.classifyRevealedRound('fib', { u1: '5', u2: '8' });
  assert.equal(spread1.outcome, 'disagreement');
  assert.equal(spread1.spread, 1);
  assert.equal(spread1.revealCallout, null);

  const spread2 = core.classifyRevealedRound('fib', { u1: '3', u2: '8' });
  assert.equal(spread2.outcome, 'disagreement');
  assert.equal(spread2.spread, 2);

  const spread4 = core.classifyRevealedRound('fib', { u1: '1', u2: '8' });
  assert.equal(spread4.outcome, 'disagreement');
  assert.equal(spread4.spread, 4);

  const tshirtSpread2 = core.classifyRevealedRound('tshirt:roof', { u1: 'S', u2: 'L', u3: '☕' });
  assert.equal(tshirtSpread2.outcome, 'disagreement');
  assert.equal(tshirtSpread2.spread, 2);
  assert.deepEqual(Array.from(tshirtSpread2.specialReactions), ['STAGE PAUSE — COFFEE BREAK']);

  const onlySpecials = core.classifyRevealedRound('fib', { u1: '?', u2: '☕' });
  assert.equal(onlySpecials.outcome, 'none');
  assert.equal(onlySpecials.estimateCount, 0);
  assert.equal(onlySpecials.revealCallout, null);
  assert.deepEqual(Array.from(onlySpecials.specialReactions), [
    'FOG OF WAR — NEEDS CLARIFICATION',
    'STAGE PAUSE — COFFEE BREAK'
  ]);
});

test('1.1 updateComboState and classifyResetCallout compute combo transitions and reset callouts', () => {
  const consensus = core.classifyRevealedRound('fib', { u1: '5', u2: '5' });
  const spread1 = core.classifyRevealedRound('fib', { u1: '5', u2: '8' });
  const spread2 = core.classifyRevealedRound('fib', { u1: '3', u2: '8' });
  const noContest = core.classifyRevealedRound('fib', { u1: '5' });

  const r1 = core.updateComboState(0, consensus);
  assert.deepEqual({ ...r1 }, { count: 1, label: null });

  const r2 = core.updateComboState(r1.count, consensus);
  assert.deepEqual({ ...r2 }, { count: 2, label: '2x' });

  const r3 = core.updateComboState(r2.count, spread1);
  assert.deepEqual({ ...r3 }, { count: 3, label: '3x' });

  const rNoContest = core.updateComboState(r3.count, noContest);
  assert.deepEqual({ ...rNoContest }, { count: 3, label: '3x' });

  const rReset = core.updateComboState(r3.count, spread2);
  assert.deepEqual({ ...rReset }, { count: 0, label: null });

  assert.equal(core.classifyResetCallout(spread2), 'REMATCH!');
  assert.equal(core.classifyResetCallout(spread1), 'REMATCH!');
  assert.equal(core.classifyResetCallout(consensus), 'GET READY FOR THE NEXT STORY!');
  assert.equal(core.classifyResetCallout(noContest), null);
  assert.equal(core.classifyResetCallout(null), null);
});

test('1.2 evaluateRoundTransition gates on revealed transitions, votes: null, repeated snapshots, and late joiners', () => {
  const unrevealed = { type: 'state', deck: 'fib:dojo', revealed: false, votes: null, users: [] };
  const consensusReveal = {
    type: 'state',
    deck: 'fib:dojo',
    revealed: true,
    votes: { u1: '5', u2: '5', u3: '?' },
    users: []
  };
  const spread1Reveal = {
    type: 'state',
    deck: 'fib:dojo',
    revealed: true,
    votes: { u1: '5', u2: '8' },
    users: []
  };
  const spread2Reveal = {
    type: 'state',
    deck: 'fib:dojo',
    revealed: true,
    votes: { u1: '3', u2: '8' },
    users: []
  };

  // Pre-reveal updates with votes: null never trigger celebrations or combo changes
  const initUnrevealed = core.evaluateRoundTransition(null, unrevealed, 0, null);
  assert.equal(initUnrevealed.triggerReveal, false);
  assert.equal(initUnrevealed.triggerReset, false);
  assert.equal(initUnrevealed.combo.count, 0);

  const preRevealUpdate = core.evaluateRoundTransition(unrevealed, unrevealed, 0, null);
  assert.equal(preRevealUpdate.triggerReveal, false);
  assert.equal(preRevealUpdate.triggerReset, false);
  assert.equal(preRevealUpdate.combo.count, 0);

  // votes: null even if revealed were true never triggers
  const nullVotesReveal = core.evaluateRoundTransition(unrevealed, { ...consensusReveal, votes: null }, 0, null);
  assert.equal(nullVotesReveal.triggerReveal, false);
  assert.equal(nullVotesReveal.combo.count, 0);

  // Round 1 consensus: combo 0 -> 1 (no label yet)
  const r1 = core.evaluateRoundTransition(unrevealed, consensusReveal, 0, null);
  assert.equal(r1.triggerReveal, true);
  assert.equal(r1.classification.revealCallout, 'PERFECT!');
  assert.deepEqual(Array.from(r1.classification.specialReactions), ['FOG OF WAR — NEEDS CLARIFICATION']);
  assert.deepEqual({ ...r1.combo }, { count: 1, label: null });

  // Repeated identical revealed snapshot does not replay or double-count combo
  const dup = core.evaluateRoundTransition(consensusReveal, consensusReveal, r1.combo.count, r1.lastRevealedClassification);
  assert.equal(dup.triggerReveal, false);
  assert.equal(dup.triggerReset, false);
  assert.deepEqual({ ...dup.combo }, { count: 1, label: null });

  // Reset after consensus -> GET READY FOR THE NEXT STORY!
  const reset1 = core.evaluateRoundTransition(consensusReveal, unrevealed, dup.combo.count, dup.lastRevealedClassification);
  assert.equal(reset1.triggerReset, true);
  assert.equal(reset1.resetCallout, 'GET READY FOR THE NEXT STORY!');
  assert.equal(reset1.lastRevealedClassification, null);
  assert.equal(reset1.combo.count, 1);

  // Round 2 consensus: combo 1 -> 2 (2x label appears)
  const r2 = core.evaluateRoundTransition(unrevealed, consensusReveal, reset1.combo.count, reset1.lastRevealedClassification);
  assert.equal(r2.triggerReveal, true);
  assert.deepEqual({ ...r2.combo }, { count: 2, label: '2x' });

  const reset2 = core.evaluateRoundTransition(consensusReveal, unrevealed, r2.combo.count, r2.lastRevealedClassification);
  assert.equal(reset2.resetCallout, 'GET READY FOR THE NEXT STORY!');

  // Round 3 one-step spread: combo 2 -> 3 (3x)
  const r3 = core.evaluateRoundTransition(unrevealed, spread1Reveal, reset2.combo.count, reset2.lastRevealedClassification);
  assert.equal(r3.triggerReveal, true);
  assert.deepEqual({ ...r3.combo }, { count: 3, label: '3x' });

  // Reset after disagreement -> REMATCH!
  const reset3 = core.evaluateRoundTransition(spread1Reveal, unrevealed, r3.combo.count, r3.lastRevealedClassification);
  assert.equal(reset3.triggerReset, true);
  assert.equal(reset3.resetCallout, 'REMATCH!');

  // Round 4 two-step spread: combo resets to 0
  const r4 = core.evaluateRoundTransition(unrevealed, spread2Reveal, reset3.combo.count, reset3.lastRevealedClassification);
  assert.equal(r4.triggerReveal, true);
  assert.deepEqual({ ...r4.combo }, { count: 0, label: null });

  // Late joiner joining during revealed round: no reveal celebration or combo change, but caches snapshot for Reset
  const lateJoin = core.evaluateRoundTransition(null, spread2Reveal, 0, null);
  assert.equal(lateJoin.triggerReveal, false);
  assert.equal(lateJoin.triggerReset, false);
  assert.equal(lateJoin.combo.count, 0);
  assert.equal(lateJoin.lastRevealedClassification.outcome, 'disagreement');

  const lateJoinReset = core.evaluateRoundTransition(spread2Reveal, unrevealed, lateJoin.combo.count, lateJoin.lastRevealedClassification);
  assert.equal(lateJoinReset.triggerReset, true);
  assert.equal(lateJoinReset.resetCallout, 'REMATCH!');
});

test('1.1 getDeckPosition maps valid Fibonacci and T-shirt cards by deck order and ignores special or unknown values', () => {
  assert.equal(core.getDeckPosition('fib', '0'), 0);
  assert.equal(core.getDeckPosition('fib', '5'), 4);
  assert.equal(core.getDeckPosition('fib', '8'), 5);
  assert.equal(core.getDeckPosition('fib:dojo', '21'), 7);
  assert.equal(core.getDeckPosition('fib', '?'), null);
  assert.equal(core.getDeckPosition('fib', '☕'), null);
  assert.equal(core.getDeckPosition('fib', '4'), null);
  assert.equal(core.getDeckPosition('fib', '99'), null);

  assert.equal(core.getDeckPosition('tshirt', 'XS'), 0);
  assert.equal(core.getDeckPosition('tshirt', 'S'), 1);
  assert.equal(core.getDeckPosition('tshirt', 'M'), 2);
  assert.equal(core.getDeckPosition('tshirt:roof', 'XL'), 4);
  assert.equal(core.getDeckPosition('tshirt', '?'), null);
  assert.equal(core.getDeckPosition('tshirt', '☕'), null);
  assert.equal(core.getDeckPosition('tshirt', 'XXL'), null);
});

test('1.1 planOutlierClash maps Fibonacci and T-shirt deck-position spreads to intensity tiers', () => {
  const users = [
    { id: 'u-low', name: '01|Alice', hasVoted: true },
    { id: 'u-high', name: '02|Bob', hasVoted: true }
  ];

  // Fibonacci 5 vs 8 -> gap 1 -> Minor Skirmish
  const fibMinor = core.planOutlierClash('fib:dojo', users, { 'u-low': '5', 'u-high': '8' });
  assert.ok(fibMinor);
  assert.equal(fibMinor.gap, 1);
  assert.equal(fibMinor.tier, 'minor');
  assert.equal(fibMinor.intensityLabel, 'Minor Skirmish');
  assert.equal(fibMinor.left.champion.userId, 'u-low');
  assert.equal(fibMinor.right.champion.userId, 'u-high');
  assert.ok(fibMinor.durationMs <= 4000);

  // Fibonacci 0 vs 2 -> gap 2 -> Counter Hit!
  const fibCounter = core.planOutlierClash('fib', users, { 'u-low': '0', 'u-high': '2' });
  assert.ok(fibCounter);
  assert.equal(fibCounter.gap, 2);
  assert.equal(fibCounter.tier, 'counter');
  assert.equal(fibCounter.intensityLabel, 'Counter Hit!');
  assert.ok(fibCounter.durationMs <= 4000);

  // Fibonacci 1 vs 21 -> gap 6 -> Critical Gap!
  const fibCritical = core.planOutlierClash('fib', users, { 'u-low': '1', 'u-high': '21' });
  assert.ok(fibCritical);
  assert.equal(fibCritical.gap, 6);
  assert.equal(fibCritical.tier, 'critical');
  assert.equal(fibCritical.intensityLabel, 'Critical Gap!');
  assert.ok(fibCritical.durationMs <= 4000);

  // T-shirt S vs M -> gap 1 -> Minor Skirmish
  const tsMinor = core.planOutlierClash('tshirt:temple', users, { 'u-low': 'S', 'u-high': 'M' });
  assert.ok(tsMinor);
  assert.equal(tsMinor.gap, 1);
  assert.equal(tsMinor.tier, 'minor');
  assert.equal(tsMinor.intensityLabel, 'Minor Skirmish');

  // T-shirt XS vs XL -> gap 4 -> Critical Gap!
  const tsCritical = core.planOutlierClash('tshirt', users, { 'u-low': 'XS', 'u-high': 'XL' });
  assert.ok(tsCritical);
  assert.equal(tsCritical.gap, 4);
  assert.equal(tsCritical.tier, 'critical');
  assert.equal(tsCritical.intensityLabel, 'Critical Gap!');
});

test('1.1 planOutlierClash breaks ties by smallest userId, preserves duplicate display names, and is arrival-order invariant', () => {
  const usersA = [
    { id: 'u-b', name: '01|Alex', hasVoted: true },
    { id: 'u-a', name: '02|Alex', hasVoted: true },
    { id: 'u-d', name: '03|Sam', hasVoted: true },
    { id: 'u-c', name: '04|Sam', hasVoted: true }
  ];
  const votesA = { 'u-b': '1', 'u-d': '3', 'u-a': '1', 'u-c': '3' };

  const usersB = usersA.slice().reverse();
  const votesB = { 'u-c': '3', 'u-a': '1', 'u-d': '3', 'u-b': '1' };

  const planA = core.planOutlierClash('fib', usersA, votesA);
  const planB = core.planOutlierClash('fib', usersB, votesB);

  assert.deepEqual(JSON.parse(JSON.stringify(planA)), JSON.parse(JSON.stringify(planB)));
  assert.equal(planA.gap, 2);
  assert.equal(planA.tier, 'counter');
  assert.equal(planA.left.champion.userId, 'u-a');
  assert.equal(planA.left.champion.displayName, 'Alex');
  assert.deepEqual(JSON.parse(JSON.stringify(planA.left.allies)), [{ userId: 'u-b', displayName: 'Alex' }]);
  assert.equal(planA.right.champion.userId, 'u-c');
  assert.equal(planA.right.champion.displayName, 'Sam');
  assert.deepEqual(JSON.parse(JSON.stringify(planA.right.allies)), [{ userId: 'u-d', displayName: 'Sam' }]);
});

test('1.1 planOutlierClash ignores special cards, excludes spectators even if present in votes, and skips no-clash cases', () => {
  const users = [
    { id: 'u-1', name: '01|Alice', hasVoted: true },
    { id: 'u-2', name: '02|Bob', hasVoted: true },
    { id: 'u-3', name: '03|Cara', hasVoted: true },
    { id: 'u-sp', name: 'SP|Observer', hasVoted: true }
  ];

  // 1, ?, 5 plus a spectator voting 21 -> clash is 1 vs 5 (gap 3 -> Counter Hit!)
  const filtered = core.planOutlierClash('fib', users, {
    'u-1': '1',
    'u-2': '?',
    'u-3': '5',
    'u-sp': '21'
  });
  assert.ok(filtered);
  assert.equal(filtered.left.champion.userId, 'u-1');
  assert.equal(filtered.right.champion.userId, 'u-3');
  assert.equal(filtered.gap, 3);
  assert.equal(filtered.tier, 'counter');

  // All equal
  assert.equal(core.planOutlierClash('fib', users, { 'u-1': '5', 'u-2': '5' }), null);
  // Single numeric vote (+ special card)
  assert.equal(core.planOutlierClash('fib', users, { 'u-1': '5', 'u-2': '?' }), null);
  // Only ? and coffee
  assert.equal(core.planOutlierClash('fib', users, { 'u-1': '?', 'u-2': '☕' }), null);
  // Only spectator + one fighter
  assert.equal(core.planOutlierClash('fib', users, { 'u-1': '1', 'u-sp': '21' }), null);
});

test('1.2 planOutlierClash handles 50-connection room deterministically and caps playback within 4000ms', () => {
  const users = [];
  const votes = {};
  const fibCards = ['0', '1', '2', '3', '5', '8', '13', '21'];

  for (let i = 1; i <= 50; i += 1) {
    const padded = String(i).padStart(2, '0');
    const id = `user-${padded}`;
    const isSpectator = i > 45;
    const code = isSpectator ? 'SP' : `0${((i - 1) % 7) + 1}`;
    users.push({ id, name: `${code}|Player ${padded}`, hasVoted: !isSpectator });
    if (!isSpectator) {
      votes[id] = fibCards[(i - 1) % fibCards.length];
    } else {
      votes[id] = '21';
    }
  }

  const plan = core.planOutlierClash('fib:dojo', users, votes);
  const reversedPlan = core.planOutlierClash('fib:dojo', users.slice().reverse(), votes);

  assert.ok(plan);
  assert.deepEqual(JSON.parse(JSON.stringify(plan)), JSON.parse(JSON.stringify(reversedPlan)));
  assert.equal(plan.left.champion.userId, 'user-01');
  assert.equal(plan.left.estimate, '0');
  // Fighters at indices 1,9,17,25,33,41 voted '0' -> 1 champion + 5 allies
  assert.equal(plan.left.allies.length, 5);
  assert.equal(plan.right.champion.userId, 'user-08');
  assert.equal(plan.right.estimate, '21');
  // Fighters at indices 8,16,24,32,40 voted '21' -> 1 champion + 4 allies (spectators 46..50 excluded)
  assert.equal(plan.right.allies.length, 4);
  assert.equal(plan.tier, 'critical');
  assert.ok(plan.durationMs > 0 && plan.durationMs <= 4000);
});

test('2.1 clash stage and settled corner DOM hooks and CSS animations exist with zero external assets', () => {
  assert.match(htmlSource, /id="clash-stage"/);
  assert.match(htmlSource, /id="clash-left-corner"/);
  assert.match(htmlSource, /id="clash-right-corner"/);
  assert.match(htmlSource, /id="clash-signature-banner"/);
  assert.match(htmlSource, /id="clash-ko-callout"/);
  assert.match(htmlSource, /id="clash-settled-corners"/);
  assert.match(htmlSource, /@keyframes clash-screen-shake/);
  assert.match(htmlSource, /@keyframes clash-ko-zoom/);
  assert.match(htmlSource, /@keyframes clash-idle-stance/);
  assert.doesNotMatch(htmlSource, /<script[^>]+src=/i);
  assert.doesNotMatch(htmlSource, /<link[^>]+href=/i);
});

test('1.1 createRevealSnapshot freezes votes/users keyed by userId and isolates from later mutations', () => {
  const users = [
    { id: 'u-1', name: '01|Alex', hasVoted: true },
    { id: 'u-2', name: '02|Alex', hasVoted: true }
  ];
  const votes = { 'u-1': '1', 'u-2': '13' };

  const snapshot = core.createRevealSnapshot('fib:dojo', users, votes);
  assert.equal(snapshot.isDisagreement, true);
  assert.ok(snapshot.plan);
  assert.equal(snapshot.plan.left.champion.userId, 'u-1');
  assert.equal(snapshot.plan.right.champion.userId, 'u-2');
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.votes), true);
  assert.equal(Object.isFrozen(snapshot.users), true);

  // Mutating original inputs must not affect the frozen snapshot
  users.push({ id: 'u-3', name: '03|Late', hasVoted: false });
  votes['u-1'] = '21';
  assert.equal(snapshot.users.length, 2);
  assert.equal(snapshot.votes['u-1'], '1');
  assert.equal(snapshot.votes['u-2'], '13');

  // Consensus and single-voter snapshots are not disagreements
  const consensusSnap = core.createRevealSnapshot('fib:dojo', users.slice(0, 2), { 'u-1': '5', 'u-2': '5' });
  assert.equal(consensusSnap.isDisagreement, false);
  assert.equal(consensusSnap.plan, null);

  const singleSnap = core.createRevealSnapshot('fib:dojo', users.slice(0, 1), { 'u-1': '8' });
  assert.equal(singleSnap.isDisagreement, false);
  assert.equal(singleSnap.plan, null);
});

test('1.1 resolveRevealPresentation handles normal, reduced-motion, and non-disagreement rounds', () => {
  const users = [
    { id: 'u-1', name: '01|Ada', hasVoted: true },
    { id: 'u-2', name: '02|Ben', hasVoted: true }
  ];
  const disagreement = core.createRevealSnapshot('fib:dojo', users, { 'u-1': '2', 'u-2': '8' });
  const consensus = core.createRevealSnapshot('fib:dojo', users, { 'u-1': '5', 'u-2': '5' });

  assert.equal(core.resolveRevealPresentation(disagreement, false), 'play-clash');
  assert.equal(core.resolveRevealPresentation(disagreement, true), 'immediate-scorecard');
  assert.equal(core.resolveRevealPresentation(consensus, false), 'scorecard-only');
  assert.equal(core.resolveRevealPresentation(consensus, true), 'scorecard-only');
  assert.equal(core.resolveRevealPresentation(null, false), 'scorecard-only');
});

test('1.1 debate timer helpers enforce 60s start, single-start guard, 1s ticks, and clean stop at zero', () => {
  const users = [
    { id: 'u-1', name: '01|Ada', hasVoted: true },
    { id: 'u-2', name: '02|Ben', hasVoted: true }
  ];
  const disagreement = core.createRevealSnapshot('fib:dojo', users, { 'u-1': '1', 'u-2': '8' });
  const consensus = core.createRevealSnapshot('fib:dojo', users, { 'u-1': '5', 'u-2': '5' });

  assert.equal(core.DEBATE_DURATION_SECONDS, 60);
  assert.equal(core.shouldStartDebateTimer(disagreement, { status: 'idle' }), true);
  assert.equal(core.shouldStartDebateTimer(disagreement, { status: 'running' }), false);
  assert.equal(core.shouldStartDebateTimer(disagreement, { status: 'expired' }), false);
  assert.equal(core.shouldStartDebateTimer(consensus, { status: 'idle' }), false);

  const t0 = 1_000_000;
  const started = core.createDebateTimerState(t0);
  assert.equal(started.status, 'running');
  assert.equal(started.remainingSeconds, 60);
  assert.equal(started.endsAt, t0 + 60_000);

  const after1s = core.tickDebateTimer(started, t0 + 1000);
  assert.equal(after1s.status, 'running');
  assert.equal(after1s.remainingSeconds, 59);

  const after59s = core.tickDebateTimer(started, t0 + 59_000);
  assert.equal(after59s.status, 'running');
  assert.equal(after59s.remainingSeconds, 1);

  const atZero = core.tickDebateTimer(started, t0 + 60_000);
  assert.equal(atZero.status, 'expired');
  assert.equal(atZero.remainingSeconds, 0);

  // Ticking past zero stays expired at 0
  const pastZero = core.tickDebateTimer(atZero, t0 + 75_000);
  assert.equal(pastZero.status, 'expired');
  assert.equal(pastZero.remainingSeconds, 0);
});

test('2.1 fight controls, debate timer, and reduced-motion DOM hooks exist in index.html', () => {
  assert.match(htmlSource, /id="skip-fight-btn"/);
  assert.match(htmlSource, /id="debate-bar"/);
  assert.match(htmlSource, /id="debate-prompt"/);
  assert.match(htmlSource, /DEFEND YOUR ESTIMATE!/);
  assert.match(htmlSource, /id="debate-timer"/);
  assert.match(htmlSource, /id="replay-fight-btn"/);
  assert.match(htmlSource, /prefers-reduced-motion: reduce/);
});

test('1.1 detectLocalVoteRecorded triggers once on false->true transition and ignores repeats/refresh', () => {
  const unvoted = {
    users: [
      { id: 'u-1', name: '01|Ada', hasVoted: false },
      { id: 'u-2', name: '02|Ben', hasVoted: false }
    ]
  };
  const voted = {
    users: [
      { id: 'u-1', name: '01|Ada', hasVoted: true },
      { id: 'u-2', name: '02|Ben', hasVoted: false }
    ]
  };
  const anotherJoined = {
    users: [
      { id: 'u-1', name: '01|Ada', hasVoted: true },
      { id: 'u-2', name: '02|Ben', hasVoted: true },
      { id: 'u-3', name: '03|Cam', hasVoted: false }
    ]
  };

  // Fresh connect / refresh (no previous snapshot) never chimes
  assert.equal(core.detectLocalVoteRecorded(null, unvoted, 'u-1'), false);
  assert.equal(core.detectLocalVoteRecorded(null, voted, 'u-1'), false);

  // First local vote recording triggers chime for local user only
  assert.equal(core.detectLocalVoteRecorded(unvoted, voted, 'u-1'), true);
  assert.equal(core.detectLocalVoteRecorded(unvoted, voted, 'u-2'), false);

  // Repeated state broadcasts while already voted do not replay chime
  assert.equal(core.detectLocalVoteRecorded(voted, anotherJoined, 'u-1'), false);
  // Another user's first vote triggers only for that user
  assert.equal(core.detectLocalVoteRecorded(voted, anotherJoined, 'u-2'), true);

  // Reset back to unvoted does not chime
  assert.equal(core.detectLocalVoteRecorded(voted, unvoted, 'u-1'), false);
});

test('1.1 planClashAudioCues schedules deterministic hit-impact and ko-echo cues from clash beats', () => {
  const users = [
    { id: 'u-1', name: '01|Ada', hasVoted: true },
    { id: 'u-2', name: '02|Ben', hasVoted: true }
  ];

  const minorPlan = core.planOutlierClash('fib:dojo', users, { 'u-1': '1', 'u-2': '2' });
  assert.deepEqual(JSON.parse(JSON.stringify(core.planClashAudioCues(minorPlan))), [
    { cue: 'hit-impact', delayMs: minorPlan.beats.strike, intensity: 'minor' }
  ]);

  const counterPlan = core.planOutlierClash('fib:dojo', users, { 'u-1': '1', 'u-2': '5' });
  assert.deepEqual(JSON.parse(JSON.stringify(core.planClashAudioCues(counterPlan))), [
    { cue: 'hit-impact', delayMs: counterPlan.beats.strike, intensity: 'counter' },
    { cue: 'hit-impact', delayMs: counterPlan.beats.finish, intensity: 'counter' }
  ]);

  const criticalPlan = core.planOutlierClash('fib:dojo', users, { 'u-1': '1', 'u-2': '21' });
  assert.deepEqual(JSON.parse(JSON.stringify(core.planClashAudioCues(criticalPlan))), [
    { cue: 'hit-impact', delayMs: criticalPlan.beats.strike, intensity: 'critical' },
    { cue: 'ko-echo', delayMs: criticalPlan.beats.finish, intensity: 'critical' }
  ]);

  assert.equal(core.planClashAudioCues(null).length, 0);
});

test('1.1 resolveRoomShortcut maps 1-9 to deck order, Space to clash skip, and enforces guards', () => {
  const fibCards = core.DECKS.fib.cards;
  const tshirtCards = core.DECKS.tshirt.cards;
  const baseCtx = {
    view: 'room',
    isConnected: true,
    isSpectator: false,
    isRevealed: false,
    clashPhase: 'idle',
    deckCards: fibCards
  };

  // Fibonacci 1..9 map to 0, 1, 2, 3, 5, 8, 13, 21, ?
  ['0', '1', '2', '3', '5', '8', '13', '21', '?'].forEach((expected, i) => {
    const res = JSON.parse(JSON.stringify(core.resolveRoomShortcut({ key: String(i + 1) }, baseCtx)));
    assert.deepEqual(res, { action: 'vote', cardValue: expected, preventDefault: true });
  });

  // T-shirt 1..7 map to XS..☕, while 8 and 9 do nothing
  const tshirtCtx = { ...baseCtx, deckCards: tshirtCards };
  assert.deepEqual(JSON.parse(JSON.stringify(core.resolveRoomShortcut({ key: '1' }, tshirtCtx))), { action: 'vote', cardValue: 'XS', preventDefault: true });
  assert.deepEqual(JSON.parse(JSON.stringify(core.resolveRoomShortcut({ key: '7' }, tshirtCtx))), { action: 'vote', cardValue: '☕', preventDefault: true });
  assert.deepEqual(JSON.parse(JSON.stringify(core.resolveRoomShortcut({ key: '8' }, tshirtCtx))), { action: 'none', preventDefault: false });
  assert.deepEqual(JSON.parse(JSON.stringify(core.resolveRoomShortcut({ key: '9' }, tshirtCtx))), { action: 'none', preventDefault: false });

  // Guards: revealed, spectator, editable target, entry view, modifier keys, repeat
  assert.equal(core.resolveRoomShortcut({ key: '3' }, { ...baseCtx, isRevealed: true }).action, 'none');
  assert.equal(core.resolveRoomShortcut({ key: '3' }, { ...baseCtx, isSpectator: true }).action, 'none');
  assert.equal(core.resolveRoomShortcut({ key: '3', isEditableTarget: true }, baseCtx).action, 'none');
  assert.equal(core.resolveRoomShortcut({ key: '3' }, { ...baseCtx, view: 'entry' }).action, 'none');
  assert.equal(core.resolveRoomShortcut({ key: '3', ctrlKey: true }, baseCtx).action, 'none');
  assert.equal(core.resolveRoomShortcut({ key: '3', repeat: true }, baseCtx).action, 'none');

  // Space skips active clash for Participant, ignored outside clash, for Spectator, and in editable targets
  assert.deepEqual(
    JSON.parse(JSON.stringify(core.resolveRoomShortcut({ key: ' ' }, { ...baseCtx, isRevealed: true, clashPhase: 'playing' }))),
    { action: 'skip-clash', preventDefault: true }
  );
  assert.equal(core.resolveRoomShortcut({ key: ' ' }, { ...baseCtx, clashPhase: 'idle' }).action, 'none');
  assert.equal(core.resolveRoomShortcut({ key: ' ' }, { ...baseCtx, isRevealed: true, clashPhase: 'settled' }).action, 'none');
  assert.equal(core.resolveRoomShortcut({ key: ' ' }, { ...baseCtx, isRevealed: true, clashPhase: 'playing', isSpectator: true }).action, 'none');
  assert.equal(core.resolveRoomShortcut({ key: ' ', isEditableTarget: true }, { ...baseCtx, isRevealed: true, clashPhase: 'playing' }).action, 'none');
});

test('2.1 sound toggle button DOM hook exists in index.html with zero external audio assets', () => {
  assert.match(htmlSource, /id="sound-toggle-btn"/);
  assert.match(htmlSource, /aria-pressed="false"/);
  assert.doesNotMatch(htmlSource, /<audio\b/i);
  assert.doesNotMatch(htmlSource, /\.(mp3|wav|ogg|m4a)\b/i);
});
