import test from 'node:test';
import assert from 'node:assert/strict';
import { LYRICS_GROUPS, parseLyrics } from '../src/lyrics.js';

test('enthält die bestätigten Gruppen-Kürzel und RGB-Farben', () => {
  assert.equal(LYRICS_GROUPS.find(group => group.code === 'PoC1').name, 'Postchorus 1');
  assert.equal(LYRICS_GROUPS.find(group => group.code === 'PrC1').name, 'Prechorus 1');
  assert.deepEqual(LYRICS_GROUPS.find(group => group.code === 'C1').color, [84, 149, 251]);
});

test('teilt Lyrics anhand leerer Absätze auf und übernimmt Gruppen bis zum nächsten Präfix', () => {
  const slides = parseLyrics('V1 - First line\nSecond line\n\nThird line\nFourth line\n\nC1 - Chorus line\nSecond chorus line');
  assert.equal(slides.length, 4); // drei Textfolien plus Instrumental
  assert.equal(slides[0].lyrics, 'First line\nSecond line');
  assert.equal(slides[1].groupCode, 'V1');
  assert.equal(slides[2].groupCode, 'C1');
  assert.equal(slides[2].lyrics, 'Chorus line\nSecond chorus line');
  assert.equal(slides[3].groupCode, 'INSTRUMENTAL');
  assert.equal(slides[3].fadeInSeconds, 1);
});

test('ordnet Übersetzungsabsätze unabhängig den entsprechenden Folien zu', () => {
  const slides = parseLyrics('V1 - First\nSecond\n\nC1 - Chorus\nAgain', 'Erste\nZweite\n\nRefrain\nNochmal');
  assert.equal(slides[0].translation, 'Erste\nZweite');
  assert.equal(slides[1].translation, 'Refrain\nNochmal');
  assert.equal(slides[2].translation, '');
});

test('erkennt die neuen Prechorus- und Postchorus-Kürzel eindeutig', () => {
  const slides = parseLyrics('PrC1 - Pre line\nNext\n\nPoC2 - Post line\nNext');
  assert.equal(slides[0].groupName, 'Prechorus 1');
  assert.equal(slides[1].groupName, 'Postchorus 2');
});

test('erkennt erweiterte Gruppen wie V2b und beginnt bei einem neuen Kürzel eine neue Folie', () => {
  const slides = parseLyrics('V2 - Erste Zeile\nPrC1 - Prechorus-Zeile\nNoch eine Zeile\n\nV2b - Zusatzvers');
  assert.equal(slides[0].groupCode, 'V2');
  assert.equal(slides[1].groupCode, 'PrC1');
  assert.equal(slides[1].lyrics, 'Prechorus-Zeile\nNoch eine Zeile');
  assert.equal(slides[2].groupCode, 'V2b');
  assert.equal(slides[2].groupName, 'Verse 2b');
  assert.deepEqual(slides[2].groupColor, LYRICS_GROUPS.find(group => group.code === 'V2').color);
});


test('erkennt Gruppenpräfixe auch ohne Bindestrich und entfernt sie aus dem Folientext', () => {
  const slides = parseLyrics('V1 First verse line\nSecond line\n\nC1 - Chorus line\nSecond chorus line');
  assert.equal(slides[0].groupCode, 'V1');
  assert.equal(slides[0].lyrics, 'First verse line\nSecond line');
  assert.equal(slides[1].groupCode, 'C1');
  assert.equal(slides[1].lyrics, 'Chorus line\nSecond chorus line');
});

test('erkennt benutzerdefinierte Gruppen-Kürzel', () => {
  const customGroups = [...LYRICS_GROUPS, { code: 'R1', name: 'Refrain', color: [10, 20, 30] }];
  const slides = parseLyrics('R1 Erste Zeile\nZweite Zeile', '', customGroups);
  assert.equal(slides[0].groupCode, 'R1');
  assert.equal(slides[0].groupName, 'Refrain');
  assert.deepEqual(slides[0].groupColor, [10, 20, 30]);
});


test('interpretiert ein einzelnes I am Zeilenanfang nicht als Instrumental-Gruppe', () => {
  const slides = parseLyrics('V1 First line\nI still have it all\n');
  assert.equal(slides[0].lyrics, 'First line\nI still have it all');
  assert.equal(slides[0].groupCode, 'V1');
  assert.equal(slides.at(-1).instrumental, true);
});
