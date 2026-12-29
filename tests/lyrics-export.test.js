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


function parseMessage(bytes) {
  const fields = [];
  let offset = 0;
  while (offset < bytes.length) {
    let tag;
    [tag, offset] = readVarint(bytes, offset);
    const number = tag >>> 3;
    const wire = tag & 7;
    let value;
    if (wire === 0) {
      [value, offset] = readVarint(bytes, offset);
    } else if (wire === 2) {
      let length;
      [length, offset] = readVarint(bytes, offset);
      value = bytes.slice(offset, offset + length);
      offset += length;
    } else if (wire === 1) {
      value = bytes.slice(offset, offset + 8);
      offset += 8;
    } else if (wire === 5) {
      value = bytes.slice(offset, offset + 4);
      offset += 4;
    } else {
      throw new Error('Unbekannter Wire-Type');
    }
    fields.push({ number, wire, value });
  }
  return fields;
}

function findRtfRangeLengths(bytes, result = []) {
  let fields;
  try {
    fields = parseMessage(bytes);
  } catch {
    return result;
  }
  const rtfField = fields.find(field =>
    field.wire === 2 &&
    new TextDecoder().decode(field.value.slice(0, 6)) === '{\\rtf1'
  );
  if (rtfField) {
    const rangeContainer = fields.find(field => field.number === 3 && field.wire === 2);
    if (rangeContainer) {
      const rangeRecord = parseMessage(rangeContainer.value).find(field => {
        if (field.number !== 13 || field.wire !== 2) return false;
        const record = parseMessage(field.value);
        return record.some(item => item.number === 2 && item.wire === 0);
      });
      if (rangeRecord) {
        const record = parseMessage(rangeRecord.value);
        const details = record.find(field => field.number === 1 && field.wire === 2);
        if (details) {
          const length = parseMessage(details.value).find(field => field.number === 2 && field.wire === 0);
          if (length) result.push(length.value);
        }
      }
    }
  }
  for (const field of fields) {
    if (field.wire === 2 && !field.value.slice(0, 6).every((byte, i) => byte === Buffer.from('{\\rtf1')[i])) {
      findRtfRangeLengths(field.value, result);
    }
  }
  return result;
}

test('aktualisiert den nativen Textformatierungsbereich auf die tatsächliche Lyrics-Zeichenlänge', () => {
  const template = new Uint8Array(readFileSync(new URL('../templates/Template_Lyrics.pro', import.meta.url)));
  const lyrics = 'This first lyric line deliberately contains more than fifty characters\\nThis second lyric line also deliberately exceeds fifty characters';
  const slides = parseLyrics(lyrics, 'Übersetzung erste Zeile\\nÜbersetzung zweite Zeile');
  const output = createNativeLyricsPresentation(slides, template, 'Long range test');
  const rangeLengths = findRtfRangeLengths(output);
  assert.ok(rangeLengths.length > 0);
  assert.equal(rangeLengths[0], slides[0].lyrics.length);
  assert.ok(rangeLengths[0] > 50);
});

test('erstellt eine native Lyrics-Präsentation mit drei Textfeldern je Liedfolie und Instrumental-Abschluss', () => {
  const template = new Uint8Array(readFileSync(new URL('../templates/Template_Lyrics.pro', import.meta.url)));
  const slides = parseLyrics(
    'V1 - First lyric line\nSecond lyric line\n\nC1 - Chorus line one\nChorus line two',
    'Erste Zeile\nZweite Zeile\n\nRefrain Zeile eins\nRefrain Zeile zwei'
  );
  const output = createNativeLyricsPresentation(slides, template, 'Test Song EN');
  const fields = parseTopLevel(output);
  const objectFields = fields.filter(field => field.number === 13);
  const groupFields = fields.filter(field => field.number === 12);
  const content = new TextDecoder('latin1').decode(output);

  assert.equal(objectFields.length, 3);
  assert.equal(groupFields.length, 3);
  assert.ok(content.includes('First lyric line'));
  assert.ok(content.includes('First lyric line')); // Originalschreibweise bleibt unverändert.
  assert.ok(content.includes('Second lyric line'));
  assert.ok(!content.includes('\\caps')); // SlideWerk erzwingt keine All-Caps-RTF-Formatierung.
  assert.ok(content.includes('Erste Zeile'));
  assert.ok(content.includes('Chorus 1'));
  assert.ok(content.includes('Instrumental'));
  assert.ok(content.includes('\x08\x09')); // Der originale Slide-Transition-Marker bleibt am Instrumental-Slide erhalten.
  const instrumentalObject = objectFields.at(-1).value;
  assert.ok(Buffer.from(instrumentalObject).includes(Buffer.from('Cross Dissolve')));
  assert.ok(Buffer.from(instrumentalObject).includes(Buffer.from([0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xf0, 0x3f]))); // Dauer: 1.0 Sekunden als Protobuf-f64.
  assert.ok(Buffer.from(instrumentalObject).includes(Buffer.from([0x30, 0x01]))); // Transition-Aktivierungsflag.
  assert.ok(content.includes('Test Song EN'));
  // Die Gruppen erhalten C1=C und V1=Q; die Instrumental-Folie behält ihren Cue-Hotkey I.
  assert.ok(content.includes('\"\x02\x08\x03'));
  assert.ok(content.includes('\"\x02\x08\x11'));
  assert.ok(content.includes('B\x02\x08\x09')); // Instrumental slide hotkey I, inherited from the source cue.
  // Der gesungene Text wird zusätzlich in das dritte RTF-Feld (Stage Display Notes) geschrieben.
  assert.equal(content.split('First lyric line').length - 1, 2);
});


test('schreibt die Instrumental-Gruppenmetadaten wie in der manuell funktionierenden PP7-Referenz', () => {
  const template = new Uint8Array(readFileSync(new URL('../templates/Template_Lyrics.pro', import.meta.url)));
  const slides = parseLyrics('V1 - First lyric line\nSecond lyric line', '');
  const output = createNativeLyricsPresentation(slides, template, 'Dissolve metadata test');
  const instrumentalGroup = parseTopLevel(output)
    .filter(field => field.number === 12)
    .map(field => {
      const group = parseMessage(field.value).find(item => item.number === 1 && item.wire === 2);
      if (!group) return null;
      const groupFields = parseMessage(group.value);
      const name = groupFields.find(item => item.number === 2 && item.wire === 2);
      return name && new TextDecoder().decode(name.value) === 'Instrumental' ? groupFields : null;
    })
    .find(Boolean);

  assert.ok(instrumentalGroup, 'Instrumental-Gruppenmetadaten vorhanden');
  const color = instrumentalGroup.find(field => field.number === 3 && field.wire === 2);
  assert.ok(color, 'Instrumental-Farbmetadaten vorhanden');
  const components = parseMessage(color.value);
  assert.deepEqual(components.map(field => field.number), [4], 'RGB bleiben implizite Protobuf-Standardwerte');
  assert.deepEqual(components.map(field => field.wire), [5]);
  assert.deepEqual([...components[0].value], [0, 0, 128, 63], 'Alpha bleibt 1.0');
  const transitionMetadata = instrumentalGroup.find(field => field.number === 4 && field.wire === 2);
  assert.ok(transitionMetadata, 'Feld 4 muss wie in der manuell korrigierten PP7-Datei vorhanden sein');
  assert.equal(transitionMetadata.value.length, 0, 'Feld 4 ist in der PP7-Referenz ein leeres Message-Feld');
});


test('behält die kanonische ProPresenter-ID des Cross-Dissolve-Typs trotz UUID-Neuzuordnung bei', () => {
  const template = new Uint8Array(readFileSync(new URL('../templates/Template_Lyrics.pro', import.meta.url)));
  const slides = parseLyrics('V1 - First lyric line\nSecond lyric line', '');
  const output = createNativeLyricsPresentation(slides, template, 'Cross Dissolve UUID test');

  const readDefinitionIdFromObject = object => {
    const field = (bytes, number) => parseMessage(bytes).find(item => item.number === number && item.wire === 2)?.value;
    const cue = field(object, 10);
    const cueData = field(cue, 23);
    const payload = field(cueData, 2);
    const transition = field(payload, 5);
    return field(transition, 2);
  };

  const templateFields = parseTopLevel(template);
  const instrumentalMeta = templateFields.filter(field => field.number === 12).find(meta => {
    const group = parseMessage(meta.value).find(field => field.number === 1 && field.wire === 2);
    const name = group && parseMessage(group.value).find(field => field.number === 2 && field.wire === 2);
    return name && new TextDecoder().decode(name.value) === 'Instrumental';
  });
  const memberText = new TextDecoder('latin1').decode(
    parseMessage(instrumentalMeta.value).find(field => field.number === 2 && field.wire === 2).value
  );
  const memberId = memberText.match(/[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i)?.[0];
  const templateObject = templateFields.filter(field => field.number === 13)
    .find(field => new TextDecoder('latin1').decode(field.value).includes(memberId));
  const generatedObject = parseTopLevel(output).filter(field => field.number === 13).at(-1);

  assert.ok(templateObject, 'Instrumental-Vorlagenobjekt gefunden');
  assert.ok(generatedObject, 'Erzeugtes Instrumental-Objekt gefunden');
  assert.deepEqual(
    [...readDefinitionIdFromObject(generatedObject.value)],
    [...readDefinitionIdFromObject(templateObject.value)],
    'Die UUID der eingebauten Cross-Dissolve-Definition darf nicht durch die Slide-UUID-Neuzuordnung verändert werden'
  );
});
