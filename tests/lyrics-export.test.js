import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLyrics } from '../src/lyrics.js';
import { createNativeLyricsPresentation } from '../src/pro-export.js';

function readVarint(bytes, offset) {
  let value = 0;
  let shift = 0;
  while (offset < bytes.length) {
    const byte = bytes[offset++];
    value |= (byte & 0x7f) << shift;
    if (!(byte & 0x80)) return [value >>> 0, offset];
    shift += 7;
  }
  throw new Error('Unvollständiger Varint');
}

function parseTopLevel(bytes) {
  const fields = [];
  let offset = 0;
  while (offset < bytes.length) {
    let tag;
    [tag, offset] = readVarint(bytes, offset);
    const number = tag >>> 3;
    const wire = tag & 7;
    if (wire !== 2) throw new Error('Unerwarteter Wire-Type');
    let length;
    [length, offset] = readVarint(bytes, offset);
    fields.push({ number, value: bytes.slice(offset, offset + length) });
    offset += length;
  }
  return fields;
}

test('erstellt eine native Lyrics-Präsentation mit drei Textfeldern je Liedfolie und Instrumental-Abschluss', () => {
  const template = new Uint8Array(readFileSync(new URL('../templates/Template_Lyrics.pro', import.meta.url)));
  const slides = parseLyrics(
    'V1 - First lyric line\nFilled with wonder of who You are\n\nC1 - Chorus line one\nChorus line two',
    'Erste Zeile\nZweite Zeile\n\nRefrain Zeile eins\nRefrain Zeile zwei'
  );
  const output = createNativeLyricsPresentation(slides, template, 'Test Song EN');
  const fields = parseTopLevel(output);
  const objectFields = fields.filter(field => field.number === 13);
  const groupFields = fields.filter(field => field.number === 12);
  const content = new TextDecoder('latin1').decode(output);

  assert.equal(objectFields.length, 3);
  assert.equal(groupFields.length, 3);
  assert.ok(content.includes('First lyric line')); // Stage Display Notes behalten die Originalschreibweise.
  assert.ok(content.includes('\\caps First lyric line\\line Filled with wonder of who You are\\caps0 '));
  assert.equal((content.match(/\\caps(?= )/g) || []).length, 2); // All-Caps wird als ein Formatierungsbereich gesetzt, nicht zeichenweise.
  assert.equal((content.match(/\\caps0 /g) || []).length, 2); // Jeder Lyrics-Textbereich wird sauber beendet.
  assert.ok(content.includes('Filled with wonder of who You are')); // Gespeicherter Lyrics-Text bleibt in Originalschreibweise erhalten.
  assert.ok(content.includes('\\caps First lyric line\\line Filled with wonder of who You are\\caps0 ')); // Ein langer, gemischt geschriebener Text bleibt vollständig im All-Caps-Formatierungsbereich.
  assert.ok(content.includes('Erste Zeile'));
  assert.ok(content.includes('\\cf2 Erste Zeile\\line Zweite Zeile')); // Übersetzung bleibt ohne All-Caps-Formatierung.
  const templateSongInfo = parseTopLevel(parseTopLevel(template).find(field => field.number === 14).value);
  assert.equal(templateSongInfo.length, 1);
  assert.equal(templateSongInfo[0].number, 3);
  assert.ok(content.includes('Chorus 1'));
  assert.ok(content.includes('Instrumental'));
  assert.ok(content.includes('\x08\x09')); // Der originale Slide-Transition-Marker bleibt am Instrumental-Slide erhalten.
  const instrumentalObject = objectFields.at(-1).value;
  assert.ok(Buffer.from(instrumentalObject).includes(Buffer.from('Cross Dissolve')));
  assert.ok(Buffer.from(instrumentalObject).includes(Buffer.from([0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xf0, 0x3f]))); // Dauer: 1.0 Sekunden als Protobuf-f64.
  assert.ok(Buffer.from(instrumentalObject).includes(Buffer.from([0x30, 0x01]))); // Transition-Aktivierungsflag.
  assert.ok(content.includes('Test Song EN'));
  const songInfo = parseTopLevel(fields.find(field => field.number === 14).value);
  assert.equal(songInfo.length, 1);
  assert.equal(songInfo[0].number, 3);
  assert.equal(new TextDecoder().decode(songInfo[0].value), 'Test Song EN');
  assert.ok(!Buffer.from(output).includes(Buffer.from([0x30, 0xa5, 0xda, 0xb9, 0x03]))); // Kein übernommener CCLI-Songcode.
  // Die Gruppen erhalten C1=C und V1=Q; die Instrumental-Folie behält ihren Cue-Hotkey I.
  assert.ok(content.includes('\"\x02\x08\x03'));
  assert.ok(content.includes('\"\x02\x08\x11'));
  assert.ok(content.includes('B\x02\x08\x09')); // Instrumental slide hotkey I, inherited from the source cue.
  // Der gesungene Text wird zusätzlich in das dritte RTF-Feld (Stage Display Notes) geschrieben.
  assert.equal(content.split('First lyric line').length - 1, 2);
});

test('wendet All Caps bei langen Lyrics über beide Zeilen durchgehend an und bewahrt die Originalschreibweise', () => {
  const template = new Uint8Array(readFileSync(new URL('../templates/Template_Lyrics.pro', import.meta.url)));
  const lyrics = 'WE APPROACH THE PRESENCE OF GOD\nFILLED WITH WONDER OF who You are';
  const slides = parseLyrics(lyrics, 'Wir kommen in Gottes Gegenwart\nErfüllt von Staunen darüber, wer Du bist');
  const output = createNativeLyricsPresentation(slides, template, 'All Caps Regression');
  const content = new TextDecoder('latin1').decode(output);

  assert.ok(content.includes('\\caps WE APPROACH THE PRESENCE OF GOD\\line FILLED WITH WONDER OF who You are\\caps0 '));
  assert.equal((content.match(/\\caps(?= )/g) || []).length, 1);
  assert.equal((content.match(/\\caps0 /g) || []).length, 1);
  assert.ok(content.includes('WE APPROACH THE PRESENCE OF GOD\\line FILLED WITH WONDER OF who You are'));
  assert.ok(content.includes('\\cf2 Wir kommen in Gottes Gegenwart\\line Erf\\u252?llt von Staunen dar'));
  assert.ok(!content.includes('\\caps Wir kommen')); // Übersetzung bleibt ohne All-Caps-Formatierung.
});
