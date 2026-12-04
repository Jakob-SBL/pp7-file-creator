/** Lyrics-Gruppen und Textaufteilung für den Lyrics-Modus. */
export const LYRICS_GROUPS = [
  { code: 'C1', name: 'Chorus 1', color: [84, 149, 251] },
  { code: 'C2', name: 'Chorus 2', color: [36, 63, 101] },
  { code: 'C3', name: 'Chorus 3', color: [48, 85, 143] },
  { code: 'C4', name: 'Chorus 4', color: [85, 149, 251] },
  { code: 'LC', name: 'Last Chorus', color: [28, 49, 78] },
  { code: 'V1', name: 'Verse 1', color: [143, 253, 254] },
  { code: 'V2', name: 'Verse 2', color: [222, 67, 249] },
  { code: 'V3', name: 'Verse 3', color: [126, 38, 142] },
  { code: 'V4', name: 'Verse 4', color: [127, 30, 80] },
  { code: 'B1', name: 'Bridge 1', color: [254, 252, 58] },
  { code: 'B2', name: 'Bridge 2', color: [230, 145, 32] },
  { code: 'B3', name: 'Bridge 3', color: [132, 83, 19] },
  { code: 'B4', name: 'Bridge 4', color: [96, 64, 15] },
  { code: 'PoC1', name: 'Postchorus 1', color: [32, 54, 250] },
  { code: 'PoC2', name: 'Postchorus 2', color: [82, 144, 145] },
  { code: 'PrC1', name: 'Prechorus 1', color: [81, 143, 86] },
  { code: 'PrC2', name: 'Prechorus 2', color: [102, 141, 33] },
  { code: 'T1', name: 'Tag 1', color: [0, 0, 0] },
  { code: 'T2', name: 'Tag 2', color: [0, 0, 0] },
  { code: 'T3', name: 'Tag 3', color: [0, 0, 0] },
  { code: 'T4', name: 'Tag 4', color: [0, 0, 0] },
  { code: 'I', name: 'Instrumental', color: [0, 0, 0] }
];

const GROUP_BY_CODE = new Map(LYRICS_GROUPS.map(group => [group.code.toLowerCase(), group]));

function describeGroup(code, availableGroups = LYRICS_GROUPS) {
  const known = availableGroups.find(group => group.code.toLowerCase() === code.toLowerCase());
  if (known) return known;
  const match = code.match(/^(PrC|PoC|LC|C|V|B|T)(\d+)?([a-z]?)$/i);
  if (!match) return { code, name: code, color: [0, 0, 0] };
  if (match[1].toLowerCase() === 'lc') return { code: 'LC', name: 'Last Chorus', color: [28, 49, 78] };
  const [, prefix, number = '', suffix = ''] = match;
  const normalizedPrefix = prefix.toLowerCase();
  const names = { c: 'Chorus', v: 'Verse', b: 'Bridge', prc: 'Prechorus', poc: 'Postchorus', t: 'Tag' };
  const base = availableGroups.find(group => group.code.toLowerCase() === `${prefix}${number}`.toLowerCase());
  return {
    code,
    name: `${names[normalizedPrefix]} ${number}${suffix}`,
    color: base?.color || [0, 0, 0]
  };
}

function splitParagraphs(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n+/)
    .map(paragraph => paragraph.split('\n').map(line => line.trim()).filter(Boolean))
    .filter(lines => lines.length);
}

/**
 * Zerlegt Lyrics in Folien mit maximal zwei Zeilen. Gruppenpräfixe am
 * Zeilenanfang werden entfernt und gelten ab dieser Folie bis zum nächsten Präfix.
 */
export function parseLyrics(lyricsText, translationText = '', availableGroups = LYRICS_GROUPS) {
  const paragraphs = splitParagraphs(lyricsText);
  const translationParagraphs = splitParagraphs(translationText);
  const slides = [];
  let currentGroup = availableGroups.find(group => group.code.toLowerCase() === 'v1') || LYRICS_GROUPS.find(group => group.code === 'V1');

  for (const paragraph of paragraphs) {
    let currentLines = [];
    const pushSlide = () => {
      if (!currentLines.length) return;
      slides.push({
        id: `lyrics-${slides.length + 1}`,
        lyrics: currentLines.join('\n'),
        translation: '',
        groupCode: currentGroup.code,
        groupName: currentGroup.name,
        groupColor: currentGroup.color
      });
      currentLines = [];
    };

    for (const rawLine of paragraph) {
      const knownCodes = availableGroups.map(group => group.code).sort((a, b) => b.length - a.length).map(code => code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      const marker = rawLine.match(new RegExp(`^(${knownCodes})(?:\\s*[-–—:]\\s*|\\s+)`, 'i')) || rawLine.match(/^(LC|PoC\d+|PrC\d+|C\d+|V\d+[a-z]?|B\d+|T\d+|I)(?:\s*[-–—:]\s*|\s+)/i);
      if (marker) {
        // Ein neuer Gruppenmarker beginnt immer eine neue Folie, auch wenn
        // er versehentlich in der zweiten Zeile eines Absatzes steht.
        pushSlide();
        currentGroup = describeGroup(marker[1], availableGroups);
      }
      const line = marker ? rawLine.slice(marker[0].length).trim() : rawLine;
      if (!line) continue;
      currentLines.push(line);
      if (currentLines.length === 2) pushSlide();
    }
    pushSlide();
  }

  const translations = [];
  for (const paragraph of translationParagraphs) {
    for (let offset = 0; offset < paragraph.length; offset += 2) {
      translations.push(paragraph.slice(offset, offset + 2).join('\n'));
    }
  }
  slides.forEach((slide, index) => { slide.translation = translations[index] || ''; });

  slides.push({
    id: `lyrics-${slides.length + 1}`,
    lyrics: '',
    translation: '',
    groupCode: 'I',
    groupName: 'Instrumental',
    groupColor: [0, 0, 0],
    instrumental: true,
    hotkey: 'I',
    fadeInSeconds: 1
  });
  return slides;
}
