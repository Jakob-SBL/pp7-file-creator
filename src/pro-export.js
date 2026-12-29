const RTF_PREFIX = '{\\rtf1';

function readVarint(bytes, offset) {
  let value = 0;
  let shift = 0;
  while (offset < bytes.length) {
    const byte = bytes[offset++];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return [value >>> 0, offset];
    shift += 7;
    if (shift > 35) throw new Error('Ungültiger Protobuf-Varint.');
  }
  throw new Error('Unvollständiger Protobuf-Varint.');
}

function writeVarint(value) {
  let n = Number(value) >>> 0;
  const out = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return Uint8Array.from(out);
}

function concatBytes(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function parseMessage(bytes) {
  const fields = [];
  let offset = 0;
  while (offset < bytes.length) {
    const start = offset;
    let tag;
    [tag, offset] = readVarint(bytes, offset);
    const number = tag >>> 3;
    const wire = tag & 7;
    if (!number) throw new Error('Ungültige Protobuf-Feldnummer.');
    let value;
    if (wire === 0) {
      [value, offset] = readVarint(bytes, offset);
    } else if (wire === 1) {
      if (offset + 8 > bytes.length) throw new Error('Unvollständiges Protobuf-Feld.');
      value = bytes.slice(offset, offset + 8);
      offset += 8;
    } else if (wire === 2) {
      let length;
      [length, offset] = readVarint(bytes, offset);
      if (offset + length > bytes.length) throw new Error('Unvollständiges Protobuf-Feld.');
      value = bytes.slice(offset, offset + length);
      offset += length;
    } else if (wire === 5) {
      if (offset + 4 > bytes.length) throw new Error('Unvollständiges Protobuf-Feld.');
      value = bytes.slice(offset, offset + 4);
      offset += 4;
    } else {
      throw new Error(`Nicht unterstützter Protobuf-Wire-Type ${wire}.`);
    }
    fields.push({ number, wire, value, original: bytes.slice(start, offset) });
  }
  return fields;
}

function encodeField(field) {
  const tag = writeVarint((field.number << 3) | field.wire);
  if (field.wire === 2) return concatBytes([tag, writeVarint(field.value.length), field.value]);
  if (field.wire === 0) return concatBytes([tag, writeVarint(field.value)]);
  return concatBytes([tag, field.value]);
}

function encodeMessage(fields) {
  return concatBytes(fields.map(encodeField));
}

/**
 * Die What-A-God-Vorlage enthält bereits einen Slide-Layer-Transition-Marker
 * am Instrumental-Slide (Slide-Objekt, Feld 8). Die Cue-Daten unter Feld 10
 * beschreiben dagegen Media-/Cue-Aktionen und sind nicht die Folien-Transition.
 * Deshalb wird der originale Slide-Transition-Marker unverändert übernommen;
 * die Media-Cue-Transition darf nicht als Ersatz manipuliert werden.
 */
function preserveInstrumentalSlideTransition(objectBytes) {
  const fields = parseMessage(objectBytes);
  const slideTransition = fields.find(field => field.number === 8 && field.wire === 2);
  if (!slideTransition) throw new Error('Der Slide-Transition-Marker der Instrumental-Folie fehlt in der Vorlage.');
  const transitionFields = parseMessage(slideTransition.value);
  if (!transitionFields.some(field => field.number === 1 && field.wire === 0 && field.value !== 0)) {
    throw new Error('Die Instrumental-Vorlage enthält keine aktive Slide-Transition.');
  }
  return objectBytes;
}

/**
 * The UUID in transition field 2 identifies ProPresenter's built-in transition
 * definition (e.g. Cross Dissolve). It must remain the canonical template UUID.
 * uuidRemapBytes() is still used for slide/group object IDs, but must not
 * rewrite this definition ID or ProPresenter treats the transition as invalid.
 *
 * Path inside the instrumental slide object:
 * field 10 (cue) -> field 23 -> field 2 -> field 5 (transition) -> field 2
 * (transition definition reference).
 */
function getNestedLengthDelimitedField(bytes, path) {
  let current = bytes;
  for (const number of path) {
    const field = parseMessage(current).find(item => item.number === number && item.wire === 2);
    if (!field) throw new Error(`Das native Transition-Feld ${number} fehlt.`);
    current = field.value;
  }
  return current;
}

function replaceNestedLengthDelimitedField(bytes, path, replacementValue) {
  const [number, ...rest] = path;
  const fields = parseMessage(bytes);
  let replaced = false;
  const updated = fields.map(field => {
    if (!replaced && field.number === number && field.wire === 2) {
      replaced = true;
      return {
        ...field,
        value: rest.length
          ? replaceNestedLengthDelimitedField(field.value, rest, replacementValue)
          : replacementValue
      };
    }
    return field;
  });
  if (!replaced) throw new Error(`Das native Transition-Feld ${number} fehlt.`);
  return encodeMessage(updated);
}

function restoreInstrumentalTransitionDefinitionId(originalObjectBytes, remappedPairBytes) {
  const transitionDefinitionPath = [10, 23, 2, 5, 2];
  const canonicalDefinitionId = getNestedLengthDelimitedField(originalObjectBytes, transitionDefinitionPath);
  const pairFields = parseMessage(remappedPairBytes);
  const objectFieldIndex = pairFields.findIndex(field => field.number === 13 && field.wire === 2);
  if (objectFieldIndex < 0) throw new Error('Das Instrumental-Slide-Objekt fehlt nach der UUID-Aktualisierung.');
  const updatedObject = replaceNestedLengthDelimitedField(
    pairFields[objectFieldIndex].value,
    transitionDefinitionPath,
    canonicalDefinitionId
  );
  return encodeMessage(pairFields.map((field, index) =>
    index === objectFieldIndex ? { ...field, value: updatedObject } : field
  ));
}

function replaceUuidText(bytes, uuid) {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  const replaced = text.replace(/[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/gi, uuid);
  return Uint8Array.from(replaced, character => character.charCodeAt(0));
}

function escapeRtfPlainText(value) {
  let out = '';
  for (const char of String(value ?? '')) {
    const code = char.codePointAt(0);
    if (char === '\\' || char === '{' || char === '}') out += `\\${char}`;
    else if (char === '\n') out += '\\line ';
    else if (char === '\r') continue;
    else if (code >= 0x20 && code <= 0x7e) out += char;
    else if (code <= 0xffff) out += `\\u${code > 32767 ? code - 65536 : code}?`;
    else {
      const scalar = code - 0x10000;
      const high = 0xd800 + (scalar >> 10);
      const low = 0xdc00 + (scalar & 0x3ff);
      out += `\\u${high - 65536}?\\u${low - 65536}?`;
    }
  }
  return out;
}

function rtfText(value, superscriptVerseNumbers = false, underlineRanges = []) {
  const text = String(value ?? '').replace(/\r\n?/g, '\n');

  const renderSegment = segment => {
    if (!superscriptVerseNumbers) return escapeRtfPlainText(segment);

    const marker = /(^|\s)(\d{1,3})(\s*)(?=[\p{L}„“»"'´(])/gu;
    let result = '';
    let cursor = 0;

    for (const match of segment.matchAll(marker)) {
      const start = match.index;
      result += escapeRtfPlainText(segment.slice(cursor, start));
      result += escapeRtfPlainText(match[1]);
      result += `\\super ${match[2]}\\nosupersub ` + match[3].replace(/ /g, "\\'20").replace(/\u00a0/g, '\\~') + escapeRtfPlainText(match[3].replace(/[ \u00a0]/g, ''));
      cursor = start + match[0].length;
    }

    result += escapeRtfPlainText(segment.slice(cursor));
    return result;
  };

  if (!underlineRanges.length) return renderSegment(text);

  let result = '';
  let cursor = 0;

  for (const range of underlineRanges) {
    const start = Math.max(cursor, range.start);
    const end = Math.min(text.length, range.end);

    if (start >= end) continue;

    result += renderSegment(text.slice(cursor, start));
    result += `\\ul ${renderSegment(text.slice(start, end))}\\ulnone `;
    cursor = end;
  }

  result += renderSegment(text.slice(cursor));
  return result;
}

function replaceRtfBody(rtfBytes, value, superscriptVerseNumbers = false, underlineRanges = [], displayCaps = false) {
  const rtf = new TextDecoder('latin1').decode(rtfBytes);
  const bodyStart = rtf.indexOf('\\cf2 ');
  const bodyEnd = rtf.lastIndexOf('}');
  if (bodyStart < 0 || bodyEnd <= bodyStart) throw new Error('Textbereich in der PP7-Vorlage wurde nicht erkannt.');
  const prefix = rtf.slice(0, bodyStart + '\\cf2 '.length);
  const suffix = rtf.slice(bodyEnd);
  const replacement = prefix + (displayCaps ? '\\caps ' : '') + rtfText(value, superscriptVerseNumbers, underlineRanges) + suffix;
  return new TextEncoder().encode(replacement);
}

function updateTextRangeMetadata(bytes, textLength) {
  const fields = parseMessage(bytes);
  let changed = false;
  const nextFields = fields.map(field => {
    if (field.number !== 13 || field.wire !== 2) return field;

    let rangeFields;
    try {
      rangeFields = parseMessage(field.value);
    } catch {
      return field;
    }

    // The range record has field 1 (a nested range with the character count)
    // and field 2 (an enabled flag). Other field-13 records describe font data.
    const rangeContainer = rangeFields.find(item => item.number === 1 && item.wire === 2);
    const enabledField = rangeFields.find(item => item.number === 2 && item.wire === 0);
    if (!rangeContainer || !enabledField) return field;

    const rangeDetails = parseMessage(rangeContainer.value);
    const lengthFieldIndex = rangeDetails.findIndex(item => item.number === 2 && item.wire === 0);
    if (lengthFieldIndex < 0) return field;

    const updatedDetails = rangeDetails.map((item, index) =>
      index === lengthFieldIndex ? { ...item, value: textLength } : item
    );
    const updatedRange = rangeFields.map(item => item === rangeContainer
      ? { ...item, value: encodeMessage(updatedDetails) }
      : item);
    changed = true;
    return { ...field, value: encodeMessage(updatedRange) };
  });

  return changed ? encodeMessage(nextFields) : bytes;
}

function transformMessage(bytes, replacements) {
  let fields;
  try {
    fields = parseMessage(bytes);
  } catch {
    return { bytes, changed: false };
  }

  // In ProPresenter's TextElement, the RTF payload (field 5) and its text
  // range metadata (inside field 3 -> field 13) are siblings. Replacing only
  // the RTF leaves the template's old character count in place, which can
  // truncate character-based formatting such as All Caps.
  const directRtfIndex = fields.findIndex(field =>
    field.wire === 2 &&
    field.value.length >= RTF_PREFIX.length &&
    new TextDecoder().decode(field.value.slice(0, RTF_PREFIX.length)) === RTF_PREFIX
  );
  const directReplacement = directRtfIndex >= 0 ? replacements.shift() : null;
  let changed = false;
  let nextFields = fields.map((field, index) => {
    if (index === directRtfIndex && directReplacement) {
      changed = true;
      return {
        ...field,
        value: replaceRtfBody(
          field.value,
          directReplacement.text,
          directReplacement.superscriptVerseNumbers,
          directReplacement.underlineRanges || [],
          directReplacement.displayCaps || false
        )
      };
    }
    if (field.wire !== 2) return field;
    const nested = transformMessage(field.value, replacements);
    if (nested.changed) {
      changed = true;
      return { ...field, value: nested.bytes };
    }
    return field;
  });

  if (directReplacement) {
    const rangeFieldIndex = nextFields.findIndex(field => field.number === 3 && field.wire === 2);
    if (rangeFieldIndex >= 0) {
      nextFields = nextFields.map((field, index) => index === rangeFieldIndex
        ? { ...field, value: updateTextRangeMetadata(field.value, String(directReplacement.text ?? '').length) }
        : field);
      changed = true;
    }
  }

  return changed ? { bytes: encodeMessage(nextFields), changed: true } : { bytes, changed: false };
}

/**
 * Füllt eine einzelne native ProPresenter-Folie auf Basis der passenden
 * .pro-Vorlage. Die vorhandenen Layout- und Theme-Daten bleiben erhalten.
 */
export function createNativeSlide(templateBytes, slide) {
  if (!(templateBytes instanceof Uint8Array)) throw new Error('Die PP7-Vorlage konnte nicht geladen werden.');
  if (!slide || !['point', 'bible', 'quote', 'baptism'].includes(slide.type)) throw new Error('Unbekannter Folientyp.');

  // Das Stichpunkt-Theme ist in PP7 konsequent in Versalien gestaltet.
  // Den Inhalt deshalb beim Export unabhängig von der Eingabe-Schreibweise
  // vereinheitlichen; die Texte im Editor selbst bleiben unverändert.
  const replacements = slide.type === 'point'
    ? [{ text: String(slide.content ?? '').toLocaleUpperCase('de-DE') }]
    : [
        {
  text: slide.type === 'baptism'
    ? `${slide.name ?? ''}\n${slide.content ?? ''}`
    : (slide.content ?? ''),
  superscriptVerseNumbers: slide.type === 'bible' || slide.type === 'baptism',
  underlineRanges: (slide.underlineRanges || []).map(range => ({
    start: range.start + (slide.type === 'baptism' ? `${slide.name ?? ''}\n`.length : 0),
    end: range.end + (slide.type === 'baptism' ? `${slide.name ?? ''}\n`.length : 0)
  }))
},
        { text: slide.type === 'quote' ? (slide.author ?? '') : (slide.reference ?? '') }
      ];

  const result = transformMessage(templateBytes, replacements);
  if (!result.changed || replacements.length) {
    throw new Error('Die Textfelder der PP7-Vorlage konnten nicht vollständig befüllt werden.');
  }
  return result.bytes;
}


const UUID_PATTERN = /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/gi;

function uuidRemapBytes(parts) {
  const combined = concatBytes(parts);
  let text = '';
  for (const byte of combined) text += String.fromCharCode(byte);
  const ids = new Map();
  const remapped = text.replace(UUID_PATTERN, id => {
    const key = id.toUpperCase();
    if (!ids.has(key)) ids.set(key, crypto.randomUUID().toUpperCase());
    return ids.get(key);
  });
  return Uint8Array.from(remapped, character => character.charCodeAt(0));
}

/**
 * Baut eine einzelne native ProPresenter-Präsentation aus mehreren
 * Einzelfolien-Vorlagen. Jede Folie behält ihre originale Layout-/Theme-Struktur.
 * Die UUIDs der Folienobjekte werden pro Folie konsistent erneuert, damit beim
 * mehrfachen Verwenden derselben Vorlage keine Objekt-IDs kollidieren.
 */
export function createNativePresentation(slides, templates) {
  if (!Array.isArray(slides) || slides.length === 0) {
    throw new Error('Es gibt keine Folien zum Exportieren.');
  }
  if (!templates?.bible || !templates?.point) {
    throw new Error('Die ProPresenter-Vorlagen sind nicht vollständig geladen.');
  }

  // Gruppenfarben: Schwarz wird grundsätzlich nicht verwendet.
  // Jede Punkt-Gruppe erhält unabhängig von ihrer Position dasselbe kräftige Rot.
  // Große, kontrastreiche Palette ohne Schwarz. Die Farben rotieren
  // über Bibelstellen- und Zitat-Gruppen, damit sich Farben seltener wiederholen.
  const palette = [
    [0.20, 0.48, 0.88, 1], // Blau
    [0.20, 0.68, 0.38, 1], // Grün
    [0.95, 0.52, 0.16, 1], // Orange
    [0.58, 0.34, 0.78, 1], // Violett
    [0.00, 0.62, 0.68, 1], // Türkis
    [0.82, 0.36, 0.58, 1], // Pink
    [0.62, 0.48, 0.20, 1], // Ocker
    [0.30, 0.62, 0.82, 1], // Himmelblau
    [0.48, 0.62, 0.22, 1], // Olivgrün
    [0.82, 0.42, 0.28, 1], // Koralle
    [0.42, 0.38, 0.72, 1], // Indigo
    [0.18, 0.62, 0.48, 1], // Jade
    [0.72, 0.30, 0.38, 1], // Weinrot
    [0.48, 0.52, 0.62, 1], // Schieferblau
    [0.72, 0.58, 0.18, 1], // Gold
    [0.36, 0.52, 0.32, 1]  // Waldgrün
  ];
  const pointGroupColor = [0.85, 0.12, 0.16, 1]; // Kräftiges Rot
  const groups = new Map();
  let lastGroupKey = null;
  let groupNumber = -1;
    // ProPresenter speichert Gruppen in Feld 12 / Unterfeld 1 der Folien-Metadaten.
  // Die Struktur wird aus der mitgelieferten Punktvorlage übernommen, damit
  // keine unbekannten PP7-Felder geraten oder verworfen werden.
  const pointBaseFields = parseMessage(templates.point);
  const pointMeta = pointBaseFields.find(field => field.number === 12);
  const pointMetaFields = pointMeta ? parseMessage(pointMeta.value) : [];
  const pointGroupField = pointMetaFields.find(field => field.number === 1);
  const groupPrototype = pointGroupField ? parseMessage(pointGroupField.value) : [];

  if (!groupPrototype.some(field => field.number === 2) || !groupPrototype.some(field => field.number === 3)) {
    throw new Error('Die Gruppenstruktur der PP7-Vorlage konnte nicht gelesen werden.');
  }
  const generated = slides.map((slide, index) => {
    const hasContent = Boolean(slide?.content?.trim());
    const hasBaptismName = slide?.type === 'baptism' && Boolean(slide?.name?.trim());
    // Tauffolien dürfen ohne Bibeltext exportiert werden: Das Namensfeld wird
    // befüllt, die Text- und Referenzfelder der Vorlage bleiben ansonsten leer.
    if (!hasContent && !hasBaptismName) throw new Error('Mindestens eine Folie enthält keinen Text. Bitte ergänze den Text vor dem Export.');
    const template = slide.type === 'point' ? templates.point : templates.bible;
    const bytes = createNativeSlide(template, slide);
    const fields = parseMessage(bytes);
    const slideFields = fields.filter(field => field.number === 12 || field.number === 13);
    const meta = slideFields.filter(field => field.number === 12);
    const objects = slideFields.filter(field => field.number === 13);

    if (meta.length !== 1 || objects.length !== 1) {
      throw new Error('Die Folienstruktur der verwendeten ProPresenter-Vorlage ist nicht eindeutig.');
    }
    const remapped = uuidRemapBytes([meta[0].original, objects[0].original]);
    const pair = parseMessage(remapped);
    const metaField = pair.find(field => field.number === 12);
    const objectField = pair.find(field => field.number === 13);

    // Ein Punkt ist immer eine eigene Gruppe. Aufeinanderfolgende Folien
    // derselben aufgeteilten Bibelstelle teilen dagegen eine Gruppe. Taucht
    // dieselbe Referenz später erneut auf, muss dafür eine neue Gruppe entstehen:
    // Sonst fasst ProPresenter beide Stellen zusammen und zieht sie im Ablauf
    // direkt zueinander, obwohl sie in der E-Mail getrennt stehen.
    const groupName = slide.type === 'point' ? 'Punkt' : slide.type === 'quote' ? 'Zitat' : slide.type === 'baptism' ? (slide.name || 'Taufe') : (slide.reference || 'Bibelstelle');
    const baseGroupKey = slide.type === 'point' ? `point:${index}` : `${slide.type}:${groupName}`;
    if (baseGroupKey !== lastGroupKey) groupNumber++;
    lastGroupKey = baseGroupKey;
    // Die Laufnummer unterscheidet getrennte Vorkommen derselben Referenz,
    // während direkt aufeinanderfolgende Teilfolien weiterhin gruppiert bleiben.
    const groupKey = `${baseGroupKey}:run:${groupNumber}`;
    if (!groups.has(groupKey)) groups.set(groupKey, {
      id: crypto.randomUUID().toUpperCase(),
      color: slide.type === 'point'
        ? pointGroupColor
        : palette[groupNumber % palette.length]
    });
    const group = groups.get(groupKey);

    const groupFields = groupPrototype.map(field => {
      if (field.number === 1 || field.number === 5) return { ...field, value: replaceUuidText(field.value, group.id) };
      if (field.number === 2) return { ...field, value: new TextEncoder().encode(groupName) };
      if (field.number === 3) {
        const colorFields = [
          { number: 1, wire: 5, value: new Uint8Array(new Float32Array([group.color[0]]).buffer) },
          { number: 2, wire: 5, value: new Uint8Array(new Float32Array([group.color[1]]).buffer) },
          { number: 3, wire: 5, value: new Uint8Array(new Float32Array([group.color[2]]).buffer) },
          { number: 4, wire: 5, value: new Uint8Array(new Float32Array([group.color[3]]).buffer) }
        ];
        return { ...field, value: encodeMessage(colorFields) };
      }
      return field;
    });
    const groupMetadataBytes = encodeMessage(groupFields);
    const nextMetaFields = parseMessage(metaField.value).map(field => field.number === 1
      ? { ...field, value: groupMetadataBytes }
      : field);
    const nextMeta = { ...metaField, value: encodeMessage(nextMetaFields) };
    return { meta: nextMeta, object: objectField, groupKey };
  });
  // ProPresenter speichert die Gruppenmetadaten einmal pro Gruppe.
  // Die einzelnen Folien-IDs werden als wiederholte Feld-2-Einträge gesammelt.
  const groupedMetadata = new Map();
  for (const item of generated) {
    const itemMetaFields = parseMessage(item.meta.value);
    const memberFields = itemMetaFields.filter(field => field.number === 2);
    if (!groupedMetadata.has(item.groupKey)) {
      groupedMetadata.set(item.groupKey, {
        meta: item.meta,
        fields: itemMetaFields.filter(field => field.number !== 2),
        members: [...memberFields]
      });
    } else {
      groupedMetadata.get(item.groupKey).members.push(...memberFields);
    }
  }
  const groupMetadata = [...groupedMetadata.values()].map(group => ({
    ...group.meta,
    value: encodeMessage([...group.fields, ...group.members])
  }));
  
  // Die Punktvorlage enthält die globalen Präsentations-/Übergangsmetadaten.
  // Wir übernehmen diese einmalig und ersetzen nur die Folienobjekte.
  const baseFields = parseMessage(templates.point);
  // Die vorhandene Präsentation enthält eine Arrangement-Liste, die pro
  // Folie auf die jeweilige Gruppen-UUID verweist. Diese Referenzen müssen
  // zu den neu erzeugten Gruppen passen, sonst bleibt das alte Song-Arrangement zurück.
  const arrangementTemplate = baseFields.find(field => field.number === 11);
  const updatedArrangement = arrangementTemplate ? {
    ...arrangementTemplate,
    value: encodeMessage([
      ...parseMessage(arrangementTemplate.value).filter(field => field.number !== 3),
      ...generated.map(item => ({
        number: 3,
        wire: 2,
        value: encodeMessage([{
          number: 1,
          wire: 2,
          value: new TextEncoder().encode(groups.get(item.groupKey).id)
        }])
      }))
    ])
  } : null;

  const outputFields = [];
  let insertedSlides = false;
  for (const field of baseFields) {
    if (field.number === 12 || field.number === 13) {
      if (!insertedSlides) {
        outputFields.push(...groupMetadata);
        outputFields.push(...generated.map(item => item.object));
        insertedSlides = true;
      }
      continue;
    }
    outputFields.push(field);
  }
  if (!insertedSlides) throw new Error('Die Basis-Präsentationsvorlage enthält keine Folienposition.');
  return encodeMessage(outputFields);
}

/**
 * Erstellt eine native Lyrics-Präsentation aus der Liedvorlage und überträgt
 * vor dem Befüllen die Text-Element-Eigenschaften des originalen PP7-Themes.
 */
export function createNativeLyricsPresentation(slides, templateBytes, presentationTitle = '') {
  if (!Array.isArray(slides) || !slides.length) {
    throw new Error('Es gibt keine Lyrics-Folien zum Exportieren.');
  }
  if (!(templateBytes instanceof Uint8Array)) {
    throw new Error('Die Lyrics-ProPresenter-Vorlage konnte nicht geladen werden.');
  }

  const baseFields = parseMessage(templateBytes);
  const metadataFields = baseFields.filter(field => field.number === 12);
  const objectFields = baseFields.filter(field => field.number === 13);
  const decoder = new TextDecoder('utf-8');

  const readGroupRecord = metadataField => {
    const metaFields = parseMessage(metadataField.value);
    const groupField = metaFields.find(field => field.number === 1);
    if (!groupField) return null;
    const groupFields = parseMessage(groupField.value);
    const nameField = groupFields.find(field => field.number === 2);
    const name = nameField ? decoder.decode(nameField.value) : '';
    const memberIds = metaFields
      .filter(field => field.number === 2)
      .map(field => decoder.decode(field.value).match(/[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i)?.[0])
      .filter(Boolean);
    return { name, groupFields, memberIds };
  };

  const sourceGroups = metadataFields.map(readGroupRecord).filter(Boolean);
  const verseGroup = sourceGroups.find(group => group.name === 'Verse 1');
  const instrumentalGroup = sourceGroups.find(group => group.name === 'Instrumental');
  if (!verseGroup || !verseGroup.memberIds.length || !instrumentalGroup || !instrumentalGroup.memberIds.length) {
    throw new Error('Die Lyrics-Vorlage enthält nicht die erwarteten Gruppen „Verse 1“ und „Instrumental“.');
  }

  const findObjectForGroup = group => objectFields.find(field => {
    const raw = new TextDecoder('latin1').decode(field.value);
    return group.memberIds.some(id => raw.includes(id));
  });
  const lyricObjectTemplate = findObjectForGroup(verseGroup);
  const instrumentalObjectTemplate = findObjectForGroup(instrumentalGroup);
  if (!lyricObjectTemplate || !instrumentalObjectTemplate) {
    throw new Error('Die originalen Lyrics- oder Instrumentalfolien konnten nicht gefunden werden.');
  }

  const lyricMetaTemplate = metadataFields.find(field => {
    const record = readGroupRecord(field);
    return record?.name === 'Verse 1' && record.memberIds.some(id =>
      new TextDecoder('latin1').decode(lyricObjectTemplate.value).includes(id)
    );
  });
  const instrumentalMetaTemplate = metadataFields.find(field => {
    const record = readGroupRecord(field);
    return record?.name === 'Instrumental' && record.memberIds.some(id =>
      new TextDecoder('latin1').decode(instrumentalObjectTemplate.value).includes(id)
    );
  });
  if (!lyricMetaTemplate || !instrumentalMetaTemplate) {
    throw new Error('Die Folien-Metadaten der Lyrics-Vorlage konnten nicht gelesen werden.');
  }

  const generated = [];
  const groups = new Map();
  const groupPrototypeByName = new Map(sourceGroups.map(group => [group.name.toLowerCase(), group.groupFields]));
  const groupPrototype = verseGroup.groupFields;
  // ProPresenter Group-Hotkeys verwenden die KeyCode-Enum-Werte.
  // Nur die ausdrücklich gewünschten Gruppen bekommen einen Hotkey.
  const groupHotkeys = { C1: 3, C2: 22, V1: 17, V2: 23, V3: 5, B1: 2, T1: 20 };

  const makeColorMessage = color => encodeMessage([
    { number: 1, wire: 5, value: new Uint8Array(new Float32Array([(Number(color?.[0]) || 0) / 255]).buffer) },
    { number: 2, wire: 5, value: new Uint8Array(new Float32Array([(Number(color?.[1]) || 0) / 255]).buffer) },
    { number: 3, wire: 5, value: new Uint8Array(new Float32Array([(Number(color?.[2]) || 0) / 255]).buffer) },
    { number: 4, wire: 5, value: new Uint8Array(new Float32Array([1]).buffer) }
  ]);

  const makeGeneratedSlide = (slide, index) => {
    const isInstrumental = Boolean(slide.instrumental);
    const sourceMeta = isInstrumental ? instrumentalMetaTemplate : lyricMetaTemplate;
    const sourceObject = isInstrumental ? instrumentalObjectTemplate : lyricObjectTemplate;
    let objectBytes = isInstrumental ? preserveInstrumentalSlideTransition(sourceObject.value) : sourceObject.value;
    if (!isInstrumental) {
      if (!String(slide.lyrics ?? '').trim()) {
        throw new Error(`Folie ${index + 1} enthält keinen Lyrics-Text.`);
      }
      const replacements = [
        { text: slide.lyrics ?? '' },
        { text: slide.translation ?? '' },
        { text: slide.lyrics ?? '' }
      ];
      const transformed = transformMessage(objectBytes, replacements);
      if (!transformed.changed || replacements.length) {
        throw new Error('Die drei Textbereiche der Lyrics-Vorlage konnten nicht vollständig befüllt werden.');
      }
      objectBytes = transformed.bytes;
    }

    let pairBytes = uuidRemapBytes([sourceMeta.original, encodeField({ ...sourceObject, value: objectBytes })]);
    if (isInstrumental) {
      // Keep the built-in Cross Dissolve definition UUID intact. Only the
      // slide/group instance UUIDs should be regenerated.
      pairBytes = restoreInstrumentalTransitionDefinitionId(objectBytes, pairBytes);
    }
    const pairFields = parseMessage(pairBytes);
    const metaField = pairFields.find(field => field.number === 12);
    const objectField = pairFields.find(field => field.number === 13);
    if (!metaField || !objectField) throw new Error('Eine Lyrics-Folie konnte nicht vorbereitet werden.');

    const groupName = isInstrumental ? 'Instrumental' : (slide.groupName || slide.groupCode || 'Verse 1');
    const groupCode = isInstrumental ? 'I' : (slide.groupCode || groupName);
    const groupKey = groupCode;
    if (!groups.has(groupKey)) groups.set(groupKey, { id: crypto.randomUUID().toUpperCase() });
    const groupId = groups.get(groupKey).id;
    const sourceGroupPrototype = groupPrototypeByName.get(groupName.toLowerCase()) || groupPrototype;

    const groupFields = sourceGroupPrototype
      // Field 4 must remain present (as an empty message) on the Instrumental
      // group. ProPresenter writes it in a manually configured transition
      // reference; dropping it makes the generated transition behave wrongly.
      .filter(field => isInstrumental ? ![5, 6].includes(field.number) : ![4, 5, 6].includes(field.number))
      .map(field => {
        if (field.number === 1) return { ...field, value: replaceUuidText(field.value, groupId) };
        if (field.number === 2) return { ...field, value: new TextEncoder().encode(groupName) };
        if (field.number === 3) {
          // Match the manually configured ProPresenter Instrumental group:
          // its black color is represented by the alpha component only (RGB
          // are protobuf defaults), not by four explicit fixed32 fields.
          const color = slide.groupColor || [0, 0, 0];
          if (isInstrumental) {
            return {
              ...field,
              value: encodeMessage([
                { number: 4, wire: 5, value: new Uint8Array(new Float32Array([1]).buffer) }
              ])
            };
          }
          return { ...field, value: makeColorMessage(color) };
        }
        return field;
      });
    if (isInstrumental && !groupFields.some(field => field.number === 4)) {
      groupFields.push({ number: 4, wire: 2, value: new Uint8Array() });
    }
    const hotkeyCode = groupHotkeys[groupCode];
    if (hotkeyCode !== undefined) {
      groupFields.push({
        number: 4,
        wire: 2,
        value: encodeMessage([{ number: 1, wire: 0, value: hotkeyCode }])
      });
    }
    const groupMetadataBytes = encodeMessage(groupFields);
    const nextMetaFields = parseMessage(metaField.value).map(field => field.number === 1
      ? { ...field, value: groupMetadataBytes }
      : field);
    const nextMeta = { ...metaField, value: encodeMessage(nextMetaFields) };
    return { meta: nextMeta, object: objectField, groupKey };
  };

  slides.forEach((slide, index) => generated.push(makeGeneratedSlide(slide, index)));
  if (!slides.some(slide => slide.instrumental)) {
    throw new Error('Die Instrumental-Folie am Ende fehlt. Bitte teile die Lyrics erneut auf.');
  }

  const groupedMetadata = new Map();
  for (const item of generated) {
    const itemMetaFields = parseMessage(item.meta.value);
    const memberFields = itemMetaFields.filter(field => field.number === 2);
    if (!groupedMetadata.has(item.groupKey)) {
      groupedMetadata.set(item.groupKey, {
        meta: item.meta,
        fields: itemMetaFields.filter(field => field.number !== 2),
        members: [...memberFields]
      });
    } else {
      groupedMetadata.get(item.groupKey).members.push(...memberFields);
    }
  }
  const groupMetadata = [...groupedMetadata.values()].map(group => ({
    ...group.meta,
    value: encodeMessage([...group.fields, ...group.members])
  }));

  // Die vorhandene Präsentation enthält eine Arrangement-Liste, die pro
  // Folie auf die jeweilige Gruppen-UUID verweist. Diese Referenzen müssen
  // zu den neu erzeugten Gruppen passen, sonst bleibt das alte Song-Arrangement zurück.
  const arrangementTemplate = baseFields.find(field => field.number === 11);
  const updatedArrangement = arrangementTemplate ? {
    ...arrangementTemplate,
    value: encodeMessage([
      ...parseMessage(arrangementTemplate.value).filter(field => field.number !== 3),
      ...generated.map(item => ({
        number: 3,
        wire: 2,
        value: encodeMessage([{
          number: 1,
          wire: 2,
          value: new TextEncoder().encode(groups.get(item.groupKey).id)
        }])
      }))
    ])
  } : null;

  const outputFields = [];
  let insertedSlides = false;
  for (const field of baseFields) {
    if (field.number === 12 || field.number === 13) {
      if (!insertedSlides) {
        outputFields.push(...groupMetadata);
        outputFields.push(...generated.map(item => item.object));
        insertedSlides = true;
      }
      continue;
    }
    if (field.number === 3 && presentationTitle.trim()) {
      outputFields.push({ ...field, value: new TextEncoder().encode(presentationTitle.trim()) });
    } else if (field.number === 11 && updatedArrangement) {
      outputFields.push(updatedArrangement);
    } else {
      outputFields.push(field);
    }
  }
  if (!insertedSlides) throw new Error('Die Lyrics-Vorlage enthält keine Folienposition.');
  return encodeMessage(outputFields);
}
