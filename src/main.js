import './style.css';
import { parseSermonEmail, removeNumericBracketMarkers } from './parser.js';
import { createNativePresentation, createNativeLyricsPresentation } from './pro-export.js';
import { parseLyrics, LYRICS_GROUPS } from './lyrics.js';
import bibleTemplateUrl from '../templates/Template_MUC-Bibelvers.pro?url';
import pointTemplateUrl from '../templates/Template_Stichpunkte.pro?url';
import lyricsTemplateUrl from '../templates/Template_Lyrics.pro?url';
import lyricsThemeUrl from '../themes/Two-Line-Theme.Theme?url';

const app = document.querySelector('#app');
app.innerHTML = `
  <header class="topbar">   <div class="topbar-inner">     <div>       <h1>PP7 file creator</h1>       <p>Predigten und Lyrics für ProPresenter vorbereiten</p>     </div>      <div class="mode-switch" role="group" aria-label="Arbeitsmodus">       <button type="button" class="mode-button active" data-mode="predigt" aria-pressed="true">         Predigt       </button>       <button type="button" class="mode-button" data-mode="lyrics" aria-pressed="false">         Lyrics       </button>     </div>      <span class="session-note">Sitzungsdaten · werden nicht dauerhaft gespeichert</span>   </div> </header>
  <main class="container">
      <!-- LYRICS MODUS -->
    <section class="panel lyrics-panel" id="lyrics-mode" hidden>

      <div class="section-heading">
        <div>
          <span class="step">LYRICS</span>
          <h2>Song vorbereiten</h2>
          <p class="subheading">
            Songtext und Übersetzung eingeben und anschließend die Folien bearbeiten.
          </p>
        </div>
      </div>

      <div class="lyrics-legend" aria-label="Gruppen-Kürzel">
        <div class="lyrics-legend-heading"><strong>Groups</strong><button type="button" class="secondary compact-button" id="add-lyrics-group">+ Neue Gruppe</button></div>
        <div class="lyrics-legend-grid" id="lyrics-legend-grid"></div>
        <div class="lyrics-group-form" id="lyrics-group-form" hidden>
          <label>Gruppenname<input id="new-group-name" type="text" placeholder="z. B. Refrain"></label>
          <label>Kürzel<input id="new-group-code" type="text" pattern="[A-Za-z][A-Za-z0-9]*" placeholder="z. B. R1"></label>
          <label>Farbe<input id="new-group-color" type="color" value="#777777"></label>
          <button type="button" class="secondary" id="save-lyrics-group">Gruppe hinzufügen</button>
        </div>
      </div>

      <div class="lyrics-filename">
        <label for="lyrics-filename">Dateiname</label>
        <input
          id="lyrics-filename"
          type="text"
          placeholder="z. B. One Way EN"
          autocomplete="off"
        >
        <span class="hint">
          Dieser Name wird später für die exportierte PP7-Datei verwendet.
        </span>
      </div>

      <div class="lyrics-input-grid">

        <div class="lyrics-input-column">
          <label for="lyrics-text">
            Lyrics
          </label>
          <textarea
            id="lyrics-text"
            class="lyrics-textarea"
            placeholder="Hier den gesungenen Songtext einfügen …

V1 First line of the song
Second line of the song

C1 Here comes the chorus
Second chorus line"
          ></textarea>
        </div>

        <div class="lyrics-input-column">
          <label for="lyrics-translation">
            Übersetzung (optional)
          </label>
          <textarea
            id="lyrics-translation"
            class="lyrics-textarea"
            placeholder="Hier die deutsche Übersetzung einfügen …

Erste Zeile des Liedes
Zweite Zeile des Liedes

Hier kommt der Refrain
Zweite Zeile des Refrains"
          ></textarea>
        </div>

      </div>

      <div class="lyrics-info">
        <strong>Hinweis:</strong>
        Leerzeilen trennen Folien. Pro Folie werden maximal zwei Textzeilen verwendet.
        Ein Gruppen-Kürzel am Zeilenanfang legt die Gruppe für die folgenden Folien fest.
      </div>

      <div class="lyrics-actions">
        <button type="button" class="primary" id="split-lyrics">Präsentation erstellen</button>
        <span class="hint" id="lyrics-slide-count">Noch keine Folien aufgeteilt</span>
      </div>
      <section class="lyrics-editor" id="lyrics-editor" hidden>
        <div class="lyrics-editor-heading"><h3>Folien bearbeiten</h3></div>
        <div id="lyrics-slide-list" class="lyrics-slide-list"></div>
        <div class="lyrics-export-actions" id="lyrics-export-actions" hidden>
          <button type="button" class="primary" id="export-lyrics">Präsentation herunterladen</button>
          <span class="hint" id="lyrics-export-status">Die Folien sind bereit für den Export.</span>
        </div>
      </section>

    </section>
    <!-- ENDE LYRICS MODUS -->
    <section class="panel input-panel predigt-only">
      <div class="section-heading"><div><span class="step">SCHRITT 1</span><h2>Predigt-E-Mail einfügen</h2></div></div>
      <textarea id="sermon-input" placeholder="Füge hier den Text deiner Predigt-E-Mail ein …"></textarea>
      <div class="actions"><button id="create-slides" class="primary">Präsentation erstellen</button><span class="hint">Bilder und Grafiken aus der E-Mail werden nicht verarbeitet.</span></div>
    </section>
    <section class="panel export-toolbar predigt-only" id="export-toolbar" hidden><button class="primary export-all-slides">Präsentation herunterladen</button></section>
    <section class="panel editor-panel predigt-only" id="editor" hidden>
      <div class="section-heading editor-heading"><div><span class="step">SCHRITT 2</span><h2>Folien bearbeiten</h2><p class="subheading">Alle Folien untereinander – Vorschau links, Bearbeitung rechts.</p></div><div class="editor-actions"><button id="add-slide" class="secondary add-slide-button">＋ Folie hinzufügen</button></div></div>
      <div class="slides-stack" id="slides-stack"></div>
      <div class="bottom-note"><strong>Gesamtexport:</strong> Alle Folien werden in ihrer aktuellen Reihenfolge in einer einzigen nativen ProPresenter-Datei gespeichert. Jede Folie erhält ihre PP7-Gruppe und Gruppenfarbe automatisch.</div>
      <div class="editor-actions editor-actions-bottom"><button class="secondary add-slide-button">＋ Folie hinzufügen</button></div>
    </section>
    <section class="panel export-bottom-toolbar predigt-only" id="export-bottom-toolbar" hidden><button class="primary export-all-slides">Präsentation herunterladen</button></section>
    <div id="empty-state" class="empty-state predigt-only"><span class="empty-icon">✦</span><strong>Noch keine Folien erstellt</strong><p>Füge oben deinen E-Mail-Text ein und klicke auf „Präsentation erstellen“.</p></div>
  </main><footer class="site-footer">Last updated: 29.12.2026</footer>`;

let slides = [];
let pendingDeletion = null;
let undoTimer = null;
const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labelFor = slide => slide.type === 'bible' ? 'Bibelstelle' : slide.type === 'baptism' ? 'Taufe' : slide.type === 'quote' ? 'Zitat' : 'Punkt';
let pastedUnderlines = [];
let customLyricsGroups = [];
let pendingLyricsDeletion = null;
let lyricsUndoTimer = null;
const getLyricsGroups = () => [...LYRICS_GROUPS, ...customLyricsGroups].sort((a, b) => a.name.localeCompare(b.name, 'de'));
const groupColorHex = color => '#' + color.map(value => Math.round(value).toString(16).padStart(2, '0')).join('');

function extractUnderlinedPhrases(doc) {
  const elements = [...doc.querySelectorAll('u, [style*="underline" i]')];

  return elements
    .filter(element => {
      const style = element.getAttribute('style') || '';
      const isUnderlined =
        element.tagName === 'U' ||
        /text-decoration(?:-line)?\s*:[^;]*underline/i.test(style);

      if (!isUnderlined) return false;

      // Verschachtelte Unterstreichungen nicht doppelt erfassen.
      return !element.parentElement?.closest('u, [style*="underline" i]');
    })
    .map(element => element.textContent.trim())
    .filter(Boolean);
}

function getUnderlineRanges(text, phrases = []) {
  if (!text || !phrases.length) return [];

  const normalize = value => String(value)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const normalizedText = normalize(text);
  const ranges = [];

  for (const phrase of phrases) {
    const normalizedPhrase = normalize(phrase);

    // Den gesamten Bibeltext nicht unterstreichen.
    if (!normalizedPhrase || normalizedPhrase === normalizedText) continue;

    const escaped = normalizedPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = escaped.replace(/\s+/g, '\\s+');
    const match = new RegExp(pattern, 'i').exec(text);

    if (match) {
      ranges.push({
        start: match.index,
        end: match.index + match[0].length
      });
    }
  }

  return ranges.sort((a, b) => a.start - b.start);
}

function renderUnderlinedText(text, ranges = []) {
  if (!ranges.length) return escapeHtml(text);

  let result = '';
  let position = 0;

  for (const range of ranges) {
    if (range.start < position) continue;

    result += escapeHtml(text.slice(position, range.start));
    result += `<u>${escapeHtml(text.slice(range.start, range.end))}</u>`;
    position = range.end;
  }

  result += escapeHtml(text.slice(position));
  return result;
}
function previewMarkup(slide) {
  const sub = ['bible', 'baptism'].includes(slide.type) ? slide.reference : slide.type === 'quote' ? slide.author : '';
  const bibleBody = renderUnderlinedText(   slide.content || '',   (slide.type === 'bible' || slide.type === 'baptism')     ? (slide.underlineRanges || [])     : [] ).replace(/(^|\s|>)(\d{1,3})(\s*)(?=[\p{L}„“»"'´(])/gu, (_, space, number, followingSpace) => `${space}<sup class="verse-number">${number}</sup>${followingSpace}`);
  const body = slide.type === 'bible' ? bibleBody : slide.type === 'baptism' ? `${escapeHtml(slide.name || '')}<br>${bibleBody}` : escapeHtml(slide.content || '');
  const theme = slide.type === 'point' ? 'point-theme-preview' : slide.type === 'quote' ? 'quote-theme-preview' : 'bible-theme-preview';
  return `<div class="preview-screen ${theme}"><div class="preview-main">${body}</div><div class="preview-sub">${escapeHtml(sub || '')}</div></div>`;
}

function updateCardPreview(index) {
  const card = document.querySelector(`[data-slide-index="${index}"]`);
  if (!card) return;
  const slide = slides[index];
  card.querySelector('.preview-wrap').innerHTML = `${previewMarkup(slide)}<div class="preview-caption">VORSCHAU · 16:9</div>`;
  card.querySelector('.slide-heading').textContent = `${index + 1}. ${labelFor(slide)}`;
  card.querySelector('.slide-summary').textContent = ['bible', 'baptism'].includes(slide.type) ? (slide.type === 'baptism' ? slide.name : slide.reference) || 'Ohne Angabe' : slide.type === 'quote' ? slide.author || 'Zitat' : (slide.content || 'Ohne Text').slice(0, 90);
  card.querySelector('.reference-field').hidden = !['bible', 'baptism'].includes(slide.type);
  card.querySelector('.author-field').hidden = slide.type !== 'quote';
  card.querySelector('.name-field').hidden = slide.type !== 'baptism';
  card.querySelector('.content-label-text').textContent = slide.type === 'bible' || slide.type === 'baptism' ? 'Bibeltext' : slide.type === 'quote' ? 'Zitattext' : 'Text';
  card.querySelector('.type-input').value = slide.type;
}

function render() {
  const passageCounts = new Map();
  for (const slide of slides) {
    if (slide.passageGroupId) passageCounts.set(slide.passageGroupId, (passageCounts.get(slide.passageGroupId) || 0) + 1);
  }
  const passagePositions = new Map();
  const cards = slides.map((slide, index) => {
    let passageInfo = null;
    if (slide.passageGroupId) {
      const part = (passagePositions.get(slide.passageGroupId) || 0) + 1;
      passagePositions.set(slide.passageGroupId, part);
      passageInfo = { part, total: passageCounts.get(slide.passageGroupId) };
    }
    const groupClass = passageInfo ? ` bible-split-card bible-split-part-${(passageInfo.part - 1) % 3}` : '';
    const groupNote = passageInfo ? `<small class="passage-group-note">Zusammengehörige Bibelstelle · Teil ${passageInfo.part} von ${passageInfo.total}</small>` : '';
    return `
    <article class="slide-editor-card${groupClass}" data-slide-index="${index}" ${slide.passageGroupId ? `data-passage-group="${escapeHtml(slide.passageGroupId)}"` : ''}>
      <div class="slide-card-heading"><div><span class="slide-heading">${index + 1}. ${labelFor(slide)}</span><small class="slide-summary">${escapeHtml(['bible', 'baptism'].includes(slide.type) ? (slide.type === 'baptism' ? slide.name : slide.reference) || 'Ohne Angabe' : slide.type === 'quote' ? slide.author || 'Zitat' : (slide.content || 'Ohne Text').slice(0, 90))}</small>${groupNote}</div><div class="card-actions"><button class="secondary small move-up" ${index === 0 ? 'disabled' : ''} title="Nach oben">↑</button><button class="secondary small move-down" ${index === slides.length - 1 ? 'disabled' : ''} title="Nach unten">↓</button><button class="secondary small duplicate-slide">Duplizieren</button><button class="danger small delete-slide">Löschen</button></div></div>
      <div class="slide-editor-layout">
        <div class="preview-wrap">${previewMarkup(slide)}<div class="preview-caption">VORSCHAU · 16:9</div></div>
        <div class="fields">
          <label>Folientyp / Theme<select class="type-input"><option value="bible" ${slide.type === 'bible' ? 'selected' : ''}>Bibelstelle</option><option value="point" ${slide.type === 'point' ? 'selected' : ''}>Punkt</option><option value="quote" ${slide.type === 'quote' ? 'selected' : ''}>Zitat</option><option value="baptism" ${slide.type === 'baptism' ? 'selected' : ''}>Taufe</option></select></label>
          <div class="name-field" ${slide.type !== 'baptism' ? 'hidden' : ''}><label>Name des Täuflings<input class="name-input" type="text" value="${escapeHtml(slide.name || '')}" placeholder="z. B. Jan"></label></div>
          <div class="reference-field" ${!['bible', 'baptism'].includes(slide.type) ? 'hidden' : ''}><label>Bibelstelle inklusive Übersetzung<input class="reference-input" type="text" value="${escapeHtml(slide.reference || '')}" placeholder="z. B. Psalm 91,9-12 (LUT)"></label></div>
          <div class="author-field" ${slide.type !== 'quote' ? 'hidden' : ''}><label>Autor<input class="author-input" type="text" value="${escapeHtml(slide.author || '')}" placeholder="Name des Autors"></label></div>
          <label class="content-label"><span class="content-label-text">${slide.type === 'bible' || slide.type === 'baptism' ? 'Bibeltext' : slide.type === 'quote' ? 'Zitattext' : 'Text'}</span><textarea class="content-input">${escapeHtml(slide.content || '')}</textarea></label>
          <span class="hint edit-hint">Änderungen werden direkt übernommen.</span>
        </div>
      </div>
    </article>`;
  });

  if (pendingDeletion) {
    const undoCard = `<div class="undo-placeholder"><div><strong>Folie gelöscht</strong><span>Du kannst diese Folie innerhalb von 10 Sekunden wiederherstellen.</span></div><button class="undo-delete">Rückgängig</button></div>`;
    cards.splice(Math.min(pendingDeletion.index, cards.length), 0, undoCard);
  }
  $('slides-stack').innerHTML = cards.join('');
  $('empty-state').hidden = slides.length > 0 || Boolean(pendingDeletion);
  $('editor').hidden = slides.length === 0 && !pendingDeletion;
  $('export-toolbar').hidden = slides.length === 0;
  $('export-bottom-toolbar').hidden = slides.length === 0;

  $('slides-stack').querySelectorAll('.undo-delete').forEach(button => button.addEventListener('click', () => {
    if (!pendingDeletion) return;
    clearTimeout(undoTimer);
    slides.splice(Math.min(pendingDeletion.index, slides.length), 0, pendingDeletion.slide);
    pendingDeletion = null;
    render();
  }));

  $('slides-stack').querySelectorAll('.slide-editor-card').forEach(card => {
    const index = Number(card.dataset.slideIndex);
    const slide = slides[index];
    card.querySelector('.type-input').addEventListener('change', e => { slide.type = e.target.value; updateCardPreview(index); });
    card.querySelector('.reference-input').addEventListener('input', e => { slide.reference = e.target.value; updateCardPreview(index); });
    card.querySelector('.author-input').addEventListener('input', e => { slide.author = e.target.value; updateCardPreview(index); });
    card.querySelector('.name-input').addEventListener('input', e => { slide.name = e.target.value; updateCardPreview(index); });
    card.querySelector('.content-input').addEventListener('input', e => {   slide.content = e.target.value;   slide.underlineRanges = getUnderlineRanges(     slide.content,     slide.underlinePhrases || []   );   updateCardPreview(index); });
    card.querySelector('.duplicate-slide').addEventListener('click', () => { slides.splice(index + 1, 0, { ...slide, id: crypto.randomUUID() }); render(); });
    card.querySelector('.delete-slide').addEventListener('click', () => {
      if (undoTimer) clearTimeout(undoTimer);
      pendingDeletion = { slide, index };
      slides.splice(index, 1);
      render();
      undoTimer = setTimeout(() => { pendingDeletion = null; render(); }, 10000);
    });
    card.querySelector('.move-up').addEventListener('click', () => { if (index > 0) { [slides[index - 1], slides[index]] = [slides[index], slides[index - 1]]; render(); } });
    card.querySelector('.move-down').addEventListener('click', () => { if (index < slides.length - 1) { [slides[index + 1], slides[index]] = [slides[index], slides[index + 1]]; render(); } });
  });
}
async function exportAllSlides(button) {
  if (!slides.length) return;
  const originalLabel = button.textContent;
  const exportButtons = [...document.querySelectorAll('.export-all-slides')];
  exportButtons.forEach(item => { item.disabled = true; item.textContent = 'Erstelle Präsentation …'; });
  try {
    const [bibleResponse, pointResponse] = await Promise.all([fetch(bibleTemplateUrl), fetch(pointTemplateUrl)]);
    if (!bibleResponse.ok || !pointResponse.ok) throw new Error('Die ProPresenter-Vorlagen konnten nicht geladen werden.');
    const [bibleBytes, pointBytes] = await Promise.all([bibleResponse.arrayBuffer(), pointResponse.arrayBuffer()]);
    const outputBytes = createNativePresentation(slides, { bible: new Uint8Array(bibleBytes), point: new Uint8Array(pointBytes) });
    const blob = new Blob([outputBytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const now = new Date();
    const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('_');
    link.download = `${date}.pro`;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    document.querySelector('.bottom-note').innerHTML = `<strong>Erfolgreich erstellt:</strong> ${slides.length} Folien wurden als eine native PP7-Datei exportiert. Die Bearbeitung bleibt in dieser Sitzung erhalten.`;
  } catch (error) {
    document.querySelector('.bottom-note').textContent = error.message || 'Die PP7-Präsentation konnte nicht erstellt werden.';
  } finally {
    exportButtons.forEach(item => { item.disabled = false; item.textContent = originalLabel; });
  }
}

document.querySelectorAll('.export-all-slides').forEach(button => button.addEventListener('click', () => exportAllSlides(button))); 
document.querySelectorAll('.add-slide-button').forEach(button => button.addEventListener('click', () => {
  slides.push({ id: crypto.randomUUID(), type: 'point', content: '', warning: false });
  render();
  document.querySelector('.slide-editor-card:last-child')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}));

// Outlook und Apple Mail stellen beim Kopieren oft jede sichtbare Zeile
// als eigenen HTML-Absatz bereit. Solche Absätze werden zu einfachen
// Zeilenumbrüchen; wirklich leere Absätze bleiben Folientrenner.
$('sermon-input').addEventListener('paste', event => {
  const html = event.clipboardData?.getData('text/html');
  if (!html) return; // Bei reinem Text das normale Einfügen verwenden.

  event.preventDefault();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  pastedUnderlines.push(...extractUnderlinedPhrases(doc));
  const output = [];
  const blockTags = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DIV', 'LI', 'P', 'SECTION']);
  const appendBreak = value => {
    if (value && !value.endsWith('\n')) output.push('\n');
  };
  const walk = node => {
    if (node.nodeType === Node.TEXT_NODE) {
      output.push(node.nodeValue || '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName;
    if (tag === 'BR') { output.push('\n'); return; }
    const isBlock = blockTags.has(tag);
    if (isBlock) appendBreak(output.join(''));
    const before = output.length;
    for (const child of node.childNodes) walk(child);
    const content = output.slice(before).join('').trim();
    if (isBlock) {
      if (!content) output.push('\n'); // leerer Absatz = bewusste Trennung
      else appendBreak(output.join(''));
    }
  };
  for (const child of doc.body.childNodes) walk(child);
  const pastedText = output.join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const textarea = event.currentTarget;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  textarea.setRangeText(pastedText, start, end, 'end');
});

$('create-slides').addEventListener('click', () => {
  const cleanedEmail = removeNumericBracketMarkers($('sermon-input').value);
  $('sermon-input').value = cleanedEmail;
  const parsed = parseSermonEmail(cleanedEmail);
  if (!parsed.length) { $('sermon-input').focus(); $('sermon-input').setCustomValidity('Bitte füge zuerst den Predigttext ein.'); $('sermon-input').reportValidity(); $('sermon-input').setCustomValidity(''); return; }
  slides = parsed.map(slide => {
  if (slide.type === 'bible' || slide.type === 'baptism') {
    slide.underlinePhrases = [...pastedUnderlines];
    slide.underlineRanges = getUnderlineRanges(
      slide.content || '',
      slide.underlinePhrases
    );
  }

  return slide;
});

  pastedUnderlines = [];
  render();
});
$('empty-state').hidden = false;
// Zwischen Predigt- und Lyrics-Modus umschalten
const modeButtons = document.querySelectorAll('.mode-button');

function setMode(mode) {
  const isLyrics = mode === 'lyrics';

  document.querySelectorAll('.predigt-only').forEach(element => {
    element.hidden = isLyrics;
  });

  $('lyrics-mode').hidden = !isLyrics;

  modeButtons.forEach(button => {
    const isActive = button.dataset.mode === mode;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });
}

modeButtons.forEach(button => {
  button.addEventListener('click', () => {
    setMode(button.dataset.mode);
  });
});

// Beim Öffnen immer mit Predigt starten
setMode('predigt');
// Lyrics und Übersetzung synchron scrollen
const lyricsTextarea = $('lyrics-text');
const translationTextarea = $('lyrics-translation');

let isSyncingScroll = false;

function syncTextareaScroll(source, target) {
  if (isSyncingScroll) return;

  isSyncingScroll = true;

  const sourceMaxScroll =
    source.scrollHeight - source.clientHeight;

  const targetMaxScroll =
    target.scrollHeight - target.clientHeight;

  const scrollRatio = sourceMaxScroll > 0
    ? source.scrollTop / sourceMaxScroll
    : 0;

  target.scrollTop = scrollRatio * targetMaxScroll;

  requestAnimationFrame(() => {
    isSyncingScroll = false;
  });
}

[lyricsTextarea, translationTextarea].forEach(field => {
  const examplePlaceholder = field.placeholder;
  field.addEventListener('focus', () => { field.placeholder = ''; }, { once: true });
  field.addEventListener('blur', () => {
    if (!field.value && !field.placeholder) field.placeholder = examplePlaceholder;
  });
});

lyricsTextarea.addEventListener('scroll', () => {
  syncTextareaScroll(lyricsTextarea, translationTextarea);
});

translationTextarea.addEventListener('scroll', () => {
  syncTextareaScroll(translationTextarea, lyricsTextarea);
});


// Gruppenübersicht und benutzerdefinierte Gruppen
function renderLyricsLegend() {
  const grid = $('lyrics-legend-grid');
  if (!grid) return;
  const groups = getLyricsGroups().filter(group => group.code.toUpperCase() !== 'I' && group.name.toLowerCase() !== 'instrumental');
  const splitAt = Math.ceil(groups.length / 2);
  grid.innerHTML = groups.map(group => `<span><i class="lyrics-legend-swatch" style="background:rgb(${group.color.join(',')})"></i><b>${escapeHtml(group.name)}</b><code>${escapeHtml(group.code)}</code>${customLyricsGroups.includes(group) ? `<button type="button" class="remove-lyrics-group" data-group-code="${escapeHtml(group.code)}" aria-label="Gruppe ${escapeHtml(group.name)} löschen">×</button>` : ''}</span>`).join('');
  grid.style.gridTemplateRows = `repeat(${splitAt}, auto)`;
  grid.querySelectorAll('.remove-lyrics-group').forEach(button => button.addEventListener('click', () => {
    const code = button.dataset.groupCode;
    customLyricsGroups = customLyricsGroups.filter(group => group.code !== code);
    renderLyricsLegend();
    if (lyricsSlides.length) {
      lyricsSlides.forEach(slide => { if (slide.groupCode === code) { const fallback = getLyricsGroups().find(group => group.code === 'V1') || LYRICS_GROUPS[0]; Object.assign(slide, { groupCode: fallback.code, groupName: fallback.name, groupColor: fallback.color }); } });
      renderLyricsSlides();
    }
  }));
}
renderLyricsLegend();
$('add-lyrics-group')?.addEventListener('click', () => { $('lyrics-group-form').hidden = !$('lyrics-group-form').hidden; });
$('save-lyrics-group')?.addEventListener('click', () => {
  const name = $('new-group-name').value.trim();
  const code = $('new-group-code').value.trim();
  const hex = $('new-group-color').value;
  if (!name || !code) { $('new-group-name').focus(); return; }
  if (code.toUpperCase() === 'I') { $('new-group-code').setCustomValidity('Das Kürzel I ist für die automatisch angefügte Instrumental-Folie reserviert.'); $('new-group-code').reportValidity(); return; }
  if (getLyricsGroups().some(group => group.code.toLowerCase() === code.toLowerCase())) {
    $('new-group-code').setCustomValidity('Dieses Kürzel ist bereits vergeben.');
    $('new-group-code').reportValidity();
    return;
  }
  $('new-group-code').setCustomValidity('');
  const color = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  customLyricsGroups.push({ name, code, color });
  customLyricsGroups.sort((a, b) => a.name.localeCompare(b.name, 'de')); 
  renderLyricsLegend();
  if (lyricsSlides.length) renderLyricsSlides();
  $('new-group-name').value = '';
  $('new-group-code').value = '';
  $('lyrics-group-form').hidden = true;
});

// Lyrics in einzelne Folien aufteilen und direkt bearbeitbar anzeigen.
let lyricsSlides = [];
const splitLyricsButton = $('split-lyrics');
if (splitLyricsButton) {
  splitLyricsButton.addEventListener('click', () => {
    try {
      lyricsSlides = parseLyrics($('lyrics-text').value, $('lyrics-translation').value, getLyricsGroups());
      if (lyricsSlides.length <= 1) {
        $('lyrics-slide-count').textContent = 'Bitte zuerst Lyrics eingeben.';
        $('lyrics-editor').hidden = true;
        $('lyrics-export-actions').hidden = true;
        return;
      }
      renderLyricsSlides();
      $('lyrics-editor').hidden = false;
      $('lyrics-export-actions').hidden = false;
      $('lyrics-export-status').textContent = 'Die Folien sind bereit für den Export.';
      $('lyrics-slide-count').textContent = `${lyricsSlides.length - 1} Textfolien + 1 Instrumental-Folie`;
    } catch (error) {
      $('lyrics-slide-count').textContent = error.message || 'Die Lyrics konnten nicht aufgeteilt werden.';
    }
  });
}

function renderLyricsPreview(slide) {
  if (slide.instrumental) return '';
  const lyricLines = String(slide.lyrics || '').replace(/\r\n?/g, '\n').split('\n');
  const translationLines = String(slide.translation || '').replace(/\r\n?/g, '\n').split('\n');
  return lyricLines.map((line, index) => `<div class="lyrics-preview-pair"><div class="lyrics-preview-lyric">${escapeHtml(line)}</div><div class="lyrics-preview-translation">${escapeHtml(translationLines[index] || '')}</div></div>`).join('');
}

function renderLyricsSlides() {
  const list = $('lyrics-slide-list');
  const availableGroups = getLyricsGroups();
  list.innerHTML = lyricsSlides.map((slide, index) => {
    const options = availableGroups.some(group => group.code === slide.groupCode)
      ? availableGroups
      : [...availableGroups, { code: slide.groupCode, name: slide.groupName, color: slide.groupColor || [0, 0, 0] }];
    return `
      <article class="lyrics-slide-card" data-lyrics-index="${index}">
        <div class="lyrics-slide-card-heading">
          <strong>Folie ${index + 1}${slide.instrumental ? ' · Instrumental' : ''}</strong>
          ${slide.instrumental ? '' : `<label class="lyrics-preview-group-label"><span>Groups</span><select class="lyrics-group-select">${options.filter(group => group.code !== 'INSTRUMENTAL' && group.name !== 'Instrumental').map(group => `<option value="${escapeHtml(group.code)}" ${slide.groupCode === group.code ? 'selected' : ''}>${escapeHtml(group.name)}</option>`).join('')}</select></label>`}
        </div>
        <div class="lyrics-slide-layout">
          <div class="lyrics-preview-column">
            <div class="lyrics-preview-frame" style="--lyrics-group-color:rgb(${(slide.groupColor || [100,100,100]).join(',')})"><div class="lyrics-slide-preview">${renderLyricsPreview(slide)}</div></div>
          </div>
          <div class="lyrics-slide-fields">
            <label>Lyrics<textarea class="lyrics-slide-original" ${slide.instrumental ? 'disabled' : ''}>${escapeHtml(slide.lyrics)}</textarea></label>
            <label>Übersetzung (optional)<textarea class="lyrics-slide-translation" ${slide.instrumental ? 'disabled' : ''}>${escapeHtml(slide.translation)}</textarea></label>
            <div class="lyrics-slide-warning" aria-live="polite"></div>
            <div class="lyrics-slide-actions">
              <button type="button" class="secondary lyrics-duplicate">Folie duplizieren</button>
              <button type="button" class="secondary lyrics-delete">Folie löschen</button>
            </div>
          </div>
        </div>
      </article>`;
  }).join('');

  if (pendingLyricsDeletion) {
    const placeholder = `<div class="undo-placeholder lyrics-undo-placeholder"><div><strong>Folie gelöscht</strong><span>Du kannst diese Folie innerhalb von 10 Sekunden wiederherstellen.</span></div><button type="button" class="undo-delete lyrics-undo-delete">Rückgängig</button></div>`;
    const cards = [...list.children];
    cards.splice(Math.min(pendingLyricsDeletion.index, cards.length), 0, Object.assign(document.createElement('div'), { innerHTML: placeholder }).firstElementChild);
    list.replaceChildren(...cards);
    list.querySelector('.lyrics-undo-delete')?.addEventListener('click', () => {
      if (!pendingLyricsDeletion) return;
      clearTimeout(lyricsUndoTimer);
      lyricsSlides.splice(Math.min(pendingLyricsDeletion.index, lyricsSlides.length), 0, pendingLyricsDeletion.slide);
      pendingLyricsDeletion = null;
      renderLyricsSlides();
      $('lyrics-slide-count').textContent = `${lyricsSlides.length - 1} Textfolien + 1 Instrumental-Folie`;
      $('lyrics-export-actions').hidden = false;
    });
  }

  list.querySelectorAll('.lyrics-slide-card').forEach(card => {
    const index = Number(card.dataset.lyricsIndex);
    const slide = lyricsSlides[index];
    const preview = card.querySelector('.lyrics-slide-preview');
    const originalField = card.querySelector('.lyrics-slide-original');
    const warning = card.querySelector('.lyrics-slide-warning');
    const updateWarning = () => {
      const longLines = slide.lyrics.split('\n').filter(line => line.length > 44);
      warning.textContent = longLines.length ? 'Achtung: Eine oder mehrere Zeilen enthalten eventuell zu viel Text.' : '';
      warning.hidden = !longLines.length;
    };
    const groupSelect = card.querySelector('.lyrics-group-select');
    groupSelect?.addEventListener('change', event => {
      const group = getLyricsGroups().find(item => item.code === event.target.value);
      if (group) { Object.assign(slide, { groupCode: group.code, groupName: group.name, groupColor: group.color }); card.querySelector('.lyrics-preview-frame').style.setProperty('--lyrics-group-color', `rgb(${group.color.join(',')})`); }
    });
    originalField.addEventListener('input', event => {
      slide.lyrics = event.target.value;
      preview.innerHTML = renderLyricsPreview(slide);
      updateWarning();
    });
    card.querySelector('.lyrics-slide-translation').addEventListener('input', event => {
      slide.translation = event.target.value;
      preview.innerHTML = renderLyricsPreview(slide);
    });
    card.querySelector('.lyrics-duplicate').addEventListener('click', () => {
      const copy = { ...slide, id: `lyrics-${Date.now()}-${index}` };
      lyricsSlides.splice(index + 1, 0, copy);
      renderLyricsSlides();
      $('lyrics-slide-count').textContent = `${lyricsSlides.length - 1} Textfolien + 1 Instrumental-Folie`;
    });
    card.querySelector('.lyrics-delete').addEventListener('click', () => {
      if (pendingLyricsDeletion) pendingLyricsDeletion = null;
      if (lyricsUndoTimer) clearTimeout(lyricsUndoTimer);
      pendingLyricsDeletion = { slide: { ...slide }, index };
      lyricsSlides.splice(index, 1);
      lyricsUndoTimer = setTimeout(() => { pendingLyricsDeletion = null; renderLyricsSlides(); }, 10000);
      renderLyricsSlides();
      $('lyrics-slide-count').textContent = `${Math.max(0, lyricsSlides.length - 1)} Textfolien + ${lyricsSlides.some(item => item.instrumental) ? 1 : 0} Instrumental-Folie`;
      $('lyrics-export-actions').hidden = lyricsSlides.length === 0;
    });
    updateWarning();
  });
}

async function exportLyricsPresentation() {
  if (!lyricsSlides.length) return;
  const button = $('export-lyrics');
  const status = $('lyrics-export-status');
  button.disabled = true;
  button.textContent = 'Erstelle PP7-Datei …';
  status.textContent = 'Die ProPresenter-Vorlage wird verarbeitet.';
  try {
    const [templateResponse, themeResponse] = await Promise.all([
      fetch(lyricsTemplateUrl),
      fetch(lyricsThemeUrl)
    ]);
    if (!templateResponse.ok) throw new Error('Die Lyrics-ProPresenter-Vorlage konnte nicht geladen werden.');
    if (!themeResponse.ok) throw new Error('Das originale Lyrics-Theme konnte nicht geladen werden.');
    const [templateBuffer, themeBuffer] = await Promise.all([
      templateResponse.arrayBuffer(),
      themeResponse.arrayBuffer()
    ]);
    const templateBytes = new Uint8Array(templateBuffer);
    const themeBytes = new Uint8Array(themeBuffer);
    const outputBytes = createNativeLyricsPresentation(lyricsSlides, templateBytes, $('lyrics-filename').value.trim() || 'Lyrics', themeBytes);
    const blob = new Blob([outputBytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const requestedName = $('lyrics-filename').value.trim() || 'Lyrics';
    const safeName = requestedName.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
    link.href = url;
    link.download = `${safeName || 'Lyrics'}.pro`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = `Fertig: ${safeName || 'Lyrics'}.pro wurde erstellt.`;
  } catch (error) {
    status.textContent = error.message || 'Die PP7-Datei konnte nicht erstellt werden.';
  } finally {
    button.disabled = false;
    button.textContent = 'Präsentation herunterladen';
  }
}
$('export-lyrics').addEventListener('click', exportLyricsPresentation);
