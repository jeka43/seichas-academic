// Контекст AI-диспетчера: бот читает и обновляет этот Google Doc.
// Документ → Расширения → Apps Script → вставить этот код → Начать развертывание → Веб-приложение
// (Выполнять от: «Я», Доступ: «Все») → скопировать URL веб-приложения в GDOC_SCRIPT_URL.
const TOKEN = 'ВСТАВЬ_ТОКЕН_ИЗ_GDOC_TOKEN';

function doGet(e) {
  if (!e || !e.parameter || e.parameter.token !== TOKEN) return json({ ok: false });
  return json({ ok: true, text: toMarkdown(DocumentApp.getActiveDocument().getBody()) });
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json({ ok: false }); }
  if (body.token !== TOKEN || typeof body.text !== 'string') return json({ ok: false });
  const lock = LockService.getDocumentLock();
  lock.waitLock(20000);
  try { writeMarkdown(DocumentApp.getActiveDocument().getBody(), body.text); } finally { lock.releaseLock(); }
  return json({ ok: true });
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Документ → Markdown: заголовки → #/##/###, пункты списка → «- »
function toMarkdown(body) {
  const H = DocumentApp.ParagraphHeading;
  const out = [];
  for (let i = 0; i < body.getNumChildren(); i++) {
    const el = body.getChild(i);
    const type = el.getType();
    if (type === DocumentApp.ElementType.LIST_ITEM) { out.push('- ' + el.asListItem().getText()); continue; }
    if (type !== DocumentApp.ElementType.PARAGRAPH) continue;
    const p = el.asParagraph();
    const t = p.getText();
    const h = p.getHeading();
    if (h === H.TITLE || h === H.HEADING1) out.push('# ' + t);
    else if (h === H.HEADING2) out.push('## ' + t);
    else if (h === H.HEADING3) out.push('### ' + t);
    else out.push(t);
  }
  return out.join('\n');
}

// Markdown → документ с настоящими заголовками и списками
function writeMarkdown(body, md) {
  const H = DocumentApp.ParagraphHeading;
  body.clear();
  md.split('\n').forEach(function (line) {
    if (line.indexOf('- ') === 0) {
      body.appendListItem(line.slice(2)).setGlyphType(DocumentApp.GlyphType.BULLET);
      return;
    }
    const m = line.match(/^(#{1,3}) (.*)$/);
    const p = body.appendParagraph(m ? m[2] : line);
    p.setHeading(m ? [H.HEADING1, H.HEADING2, H.HEADING3][m[1].length - 1] : H.NORMAL);
  });
  // clear() оставляет пустой первый абзац — убираем его
  if (body.getNumChildren() > 1 && body.getChild(0).getType() === DocumentApp.ElementType.PARAGRAPH
      && body.getChild(0).asParagraph().getText() === '') {
    body.removeChild(body.getChild(0));
  }
}
