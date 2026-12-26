/**
 * ASCD Native DOCX (OOXML) Generator — 100% Offline, Zero Dependencies
 * Gera ficheiros .docx reais (Office Open XML) totalmente compatíveis com:
 * - Microsoft Word (iPadOS, iOS, Windows, macOS)
 * - Apple Pages (iPadOS, iOS, macOS)
 * - Google Docs (iPadOS, Android, Web)
 * - LibreOffice Writer
 */
(function (global) {
  'use strict';

  // ── 1. CRC-32 & Minimal Standards-Compliant ZIP Builder (STORE, UTF-8) ──
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function strToUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str);
    }
    const encoded = unescape(encodeURIComponent(str));
    const arr = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i++) arr[i] = encoded.charCodeAt(i);
    return arr;
  }

  function base64ToUint8Array(base64) {
    const clean = (base64 || '').replace(/\s+/g, '');
    if (typeof atob === 'function') {
      const bin = atob(clean);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(clean, 'base64'));
    }
    return new Uint8Array(0);
  }

  function buildZip(entries) {
    // entries: Array<{ name: string, data: Uint8Array }>
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;

    const now = new Date();
    const dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | ((now.getSeconds() >> 1) & 0x1F);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0x0F) << 5) | (now.getDate() & 0x1F);

    for (const entry of entries) {
      const nameBytes = strToUtf8Bytes(entry.name);
      const dataBytes = entry.data instanceof Uint8Array ? entry.data : strToUtf8Bytes(String(entry.data || ''));
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      // Local File Header (30 bytes + name)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034B50, true); // signature
      lv.setUint16(4, 20, true);         // version needed (2.0)
      lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
      lv.setUint16(8, 0, true);          // compression: 0 (STORE)
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);         // extra len
      localHeader.set(nameBytes, 30);

      localChunks.push(localHeader, dataBytes);

      // Central Directory Header (46 bytes + name)
      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014B50, true); // signature
      cv.setUint16(4, 20, true);         // version made by
      cv.setUint16(6, 20, true);         // version needed
      cv.setUint16(8, 0x0800, true);     // UTF-8 flag
      cv.setUint16(10, 0, true);         // compression: STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);         // extra len
      cv.setUint16(32, 0, true);         // comment len
      cv.setUint16(34, 0, true);         // disk number
      cv.setUint16(36, 0, true);         // internal attrs
      cv.setUint32(38, 0, true);         // external attrs
      cv.setUint32(42, offset, true);    // local header offset
      centralHeader.set(nameBytes, 46);

      centralChunks.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const c of centralChunks) centralSize += c.length;

    // End of Central Directory (22 bytes)
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054B50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true);

    const totalLen = centralOffset + centralSize + eocd.length;
    const result = new Uint8Array(totalLen);
    let pos = 0;
    for (const chunk of localChunks) {
      result.set(chunk, pos);
      pos += chunk.length;
    }
    for (const chunk of centralChunks) {
      result.set(chunk, pos);
      pos += chunk.length;
    }
    result.set(eocd, pos);
    return result;
  }

  // ── 2. XML Helpers ──
  function xmlEsc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  }

  function hex6(colorStr, fallback) {
    const s = String(colorStr || '').trim();
    const m = s.match(/^#?([0-9a-fA-F]{6})$/);
    if (m) return m[1].toUpperCase();
    return (fallback || '8C231D').replace('#', '').toUpperCase();
  }

  function detectHighlightHex(bgVal) {
    const b = String(bgVal || '').trim().toLowerCase();
    if (!b) return null;
    if (b.includes('bbf7d0') || b.includes('187, 247, 208')) return 'BBF7D0';
    if (b.includes('fef08a') || b.includes('254, 240, 138')) return 'FEF08A';
    if (b.includes('fecdd3') || b.includes('254, 205, 211')) return 'FECDD3';
    if (b.includes('bae6fd') || b.includes('186, 230, 253')) return 'BAE6FD';
    return null;
  }

  function buildRunXml(text, fmt) {
    if (!text) return '';
    const rPr = [];
    rPr.push('<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/>');
    if (fmt.bold) rPr.push('<w:b/>');
    if (fmt.italic) rPr.push('<w:i/>');
    if (fmt.underline) rPr.push('<w:u w:val="single"/>');
    if (fmt.color) rPr.push(`<w:color w:val="${hex6(fmt.color, '1C1C1E')}"/>`);
    else rPr.push('<w:color w:val="1C1C1E"/>');
    if (fmt.sizeHalfPt) rPr.push(`<w:sz w:val="${fmt.sizeHalfPt}"/><w:szCs w:val="${fmt.sizeHalfPt}"/>`);
    if (fmt.highlightHex) rPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${fmt.highlightHex}"/>`);

    return `<w:r><w:rPr>${rPr.join('')}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
  }

  function buildParagraphXml(runsXml, opts) {
    const o = opts || {};
    const pPr = [];
    if (o.spacingBefore != null || o.spacingAfter != null || o.line != null) {
      const attrs = [];
      if (o.spacingBefore != null) attrs.push(`w:before="${o.spacingBefore}"`);
      if (o.spacingAfter != null) attrs.push(`w:after="${o.spacingAfter}"`);
      if (o.line != null) attrs.push(`w:line="${o.line}" w:lineRule="auto"`);
      pPr.push(`<w:spacing ${attrs.join(' ')}/>`);
    }
    if (o.align && ['left', 'center', 'right', 'both'].includes(o.align)) {
      pPr.push(`<w:jc w:val="${o.align}"/>`);
    }
    if (o.indentLeft) {
      pPr.push(`<w:ind w:left="${o.indentLeft}"/>`);
    }
    if (o.borderBottomColor || o.borderLeftColor) {
      const bParts = [];
      if (o.borderBottomColor) {
        bParts.push(`<w:bottom w:val="single" w:sz="12" w:space="4" w:color="${hex6(o.borderBottomColor)}"/>`);
      }
      if (o.borderLeftColor) {
        bParts.push(`<w:left w:val="single" w:sz="18" w:space="8" w:color="${hex6(o.borderLeftColor)}"/>`);
      }
      pPr.push(`<w:pBdr>${bParts.join('')}</w:pBdr>`);
    }
    if (o.shadingFill) {
      pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${hex6(o.shadingFill)}"/>`);
    }
    const pPrXml = pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';
    return `<w:p>${pPrXml}${runsXml || ''}</w:p>`;
  }

  function buildImageParagraphXml(rId, imgIndex, widthPx, heightPx) {
    // Max width: 15.5 cm (~5580000 EMUs). 1 cm = 360000 EMUs.
    const maxCx = 5580000;
    const maxCy = 7200000;
    let cx = Math.round((widthPx || 600) * 9525);
    let cy = Math.round((heightPx || 400) * 9525);
    if (cx > maxCx) {
      const ratio = maxCx / cx;
      cx = maxCx;
      cy = Math.round(cy * ratio);
    }
    if (cy > maxCy) {
      const ratio = maxCy / cy;
      cy = maxCy;
      cx = Math.round(cx * ratio);
    }
    const docPrId = 100 + imgIndex;
    return `<w:p><w:pPr><w:spacing w:before="120" w:after="120"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="Imagem ${imgIndex}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="image${imgIndex}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  }

  function registerDataUrlImage(dataUrl, mediaList) {
    const match = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg|gif);base64,(.+)$/i);
    if (!match) return null;
    const rawExt = match[1].toLowerCase();
    const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
    const bytes = base64ToUint8Array(match[2]);
    if (!bytes || bytes.length === 0) return null;
    const idx = mediaList.length + 1;
    const rId = `rIdImg${idx}`;
    const target = `media/image${idx}.${ext}`;
    mediaList.push({ rId, target, zipPath: `word/${target}`, bytes, ext });
    return { rId, idx };
  }

  // ── 3. HTML -> OOXML Paragraphs Converter ──
  function htmlToDocxParagraphs(html, mediaList, defaultOpts) {
    if (!html || typeof document === 'undefined') return [];
    const container = document.createElement('div');
    container.innerHTML = html;

    const paragraphs = [];
    let currentRuns = [];
    let currentAlign = null;

    function flushRuns(extraOpts) {
      if (currentRuns.length > 0) {
        paragraphs.push(buildParagraphXml(currentRuns.join(''), Object.assign({
          spacingAfter: 120,
          line: 312,
          align: currentAlign || undefined
        }, defaultOpts || {}, extraOpts || {})));
        currentRuns = [];
        currentAlign = null;
      }
    }

    function walk(node, inheritedFmt) {
      if (!node) return;
      if (node.nodeType === 3) { // TEXT_NODE
        const txt = node.nodeValue || '';
        if (txt.replace(/\u200B/g, '') !== '') {
          currentRuns.push(buildRunXml(txt, inheritedFmt));
        }
        return;
      }
      if (node.nodeType !== 1) return;

      const tag = node.tagName.toLowerCase();

      if (tag === 'br') {
        currentRuns.push('<w:r><w:br/></w:r>');
        return;
      }

      if (tag === 'img') {
        const src = node.getAttribute('src') || '';
        const reg = registerDataUrlImage(src, mediaList);
        if (reg) {
          flushRuns();
          const w = parseInt(node.getAttribute('width'), 10) || 640;
          const h = parseInt(node.getAttribute('height'), 10) || 440;
          paragraphs.push(buildImageParagraphXml(reg.rId, reg.idx, w, h));
        }
        return;
      }

      const nextFmt = Object.assign({}, inheritedFmt);
      if (tag === 'b' || tag === 'strong') nextFmt.bold = true;
      if (tag === 'i' || tag === 'em') nextFmt.italic = true;
      if (tag === 'u') nextFmt.underline = true;

      if (node.style) {
        const fw = node.style.fontWeight;
        if (fw === 'bold' || parseInt(fw, 10) >= 600) nextFmt.bold = true;
        if (node.style.fontStyle === 'italic') nextFmt.italic = true;
        if ((node.style.textDecoration || '').includes('underline')) nextFmt.underline = true;
        const hl = detectHighlightHex(node.style.backgroundColor || node.style.background);
        if (hl) nextFmt.highlightHex = hl;
        if (node.style.fontSize) {
          const px = parseFloat(node.style.fontSize);
          if (!isNaN(px) && px >= 8 && px <= 48) {
            nextFmt.sizeHalfPt = Math.round(px * 0.75 * 2);
          }
        }
      }

      const isBlock = ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'li', 'blockquote', 'figure', 'figcaption', 'pre'].includes(tag);
      if (isBlock) {
        flushRuns();
        const ta = node.style && node.style.textAlign;
        if (ta === 'center' || ta === 'right' || ta === 'left') currentAlign = ta;
        else if (ta === 'justify') currentAlign = 'both';

        if (tag === 'h1') { nextFmt.bold = true; nextFmt.sizeHalfPt = 32; }
        else if (tag === 'h2') { nextFmt.bold = true; nextFmt.sizeHalfPt = 28; }
        else if (tag === 'h3' || tag === 'h4') { nextFmt.bold = true; nextFmt.sizeHalfPt = 24; }
        else if (tag === 'figcaption') { nextFmt.italic = true; nextFmt.sizeHalfPt = 18; nextFmt.color = '666666'; }

        if (tag === 'li') {
          currentRuns.push(buildRunXml('• ', nextFmt));
        }
      }

      for (let i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i], nextFmt);
      }

      if (isBlock) {
        flushRuns(tag === 'li' ? { indentLeft: 360, spacingAfter: 80 } : {});
      }
    }

    walk(container, { sizeHalfPt: 23 }); // 11.5pt default
    flushRuns();
    return paragraphs;
  }

  // ── 4. Public API: generateDocxBlob(items, options) ──
  function generateDocxBlob(items, options) {
    const opts = options || {};
    const pal = opts.palette || { accent: '#8C231D', accentDark: '#6E1A15', tintBg: '#FAF3F2', border: '#E4CAC8' };
    const fallbackType = opts.typeName || '';
    const formatDateFn = typeof opts.formatDate === 'function' ? opts.formatDate : (d => d || '');

    const mediaList = [];
    const bodyXmlParts = [];

    items.forEach((item, idx) => {
      // 1. Título com cor e linha do tema ativo
      const titleText = item.title || 'Anotação ASCD';
      bodyXmlParts.push(buildParagraphXml(
        buildRunXml(titleText, { bold: true, sizeHalfPt: 36, color: pal.accentDark }),
        { spacingBefore: 0, spacingAfter: 180, borderBottomColor: pal.accent }
      ));

      // 2. Metadados limpos (sem repetir Tipo / Categoria)
      const dateStr = item.date ? formatDateFn(item.date) : new Date().toLocaleDateString('pt-PT');
      const label = item.category || item.type || fallbackType;
      const metaRuns = [];
      if (label) {
        metaRuns.push(buildRunXml(label, { bold: true, sizeHalfPt: 20, color: pal.accentDark }));
        metaRuns.push(buildRunXml('   •   Data: ', { bold: true, sizeHalfPt: 20, color: '4B5563' }));
        metaRuns.push(buildRunXml(dateStr, { sizeHalfPt: 20, color: '374151' }));
      } else {
        metaRuns.push(buildRunXml('Data: ', { bold: true, sizeHalfPt: 20, color: '4B5563' }));
        metaRuns.push(buildRunXml(dateStr, { sizeHalfPt: 20, color: '374151' }));
      }
      if (item.preacher) {
        metaRuns.push('<w:r><w:br/></w:r>');
        metaRuns.push(buildRunXml('Pregador / Orador: ', { bold: true, sizeHalfPt: 20, color: '4B5563' }));
        metaRuns.push(buildRunXml(item.preacher, { sizeHalfPt: 20, color: '374151' }));
      }
      if (item.passage) {
        metaRuns.push('<w:r><w:br/></w:r>');
        metaRuns.push(buildRunXml('Passagem Bíblica: ', { bold: true, sizeHalfPt: 20, color: '4B5563' }));
        metaRuns.push(buildRunXml(item.passage, { sizeHalfPt: 20, color: '374151' }));
      }
      if (item.verse) {
        metaRuns.push('<w:r><w:br/></w:r>');
        metaRuns.push(buildRunXml('Passagem / Tema: ', { bold: true, sizeHalfPt: 20, color: '4B5563' }));
        metaRuns.push(buildRunXml(item.verse, { sizeHalfPt: 20, color: '374151' }));
      }

      bodyXmlParts.push(buildParagraphXml(metaRuns.join(''), {
        spacingBefore: 40,
        spacingAfter: 200,
        line: 300,
        shadingFill: pal.tintBg,
        borderLeftColor: pal.accent,
        indentLeft: 140
      }));

      // 3. Devocional (Diário)
      if (item.prayer && String(item.prayer).replace(/<[^>]*>/g, '').trim()) {
        bodyXmlParts.push(buildParagraphXml(
          buildRunXml('Devocional:', { bold: true, sizeHalfPt: 22, color: pal.accentDark }),
          { spacingBefore: 120, spacingAfter: 80, borderLeftColor: pal.accent, indentLeft: 140 }
        ));
        const prayerParas = htmlToDocxParagraphs(item.prayer, mediaList, { indentLeft: 140 });
        bodyXmlParts.push(...prayerParas);
      }

      // 4. Tarefas / Metas (Diário)
      if (Array.isArray(item.tasks) && item.tasks.length > 0) {
        bodyXmlParts.push(buildParagraphXml(
          buildRunXml('O que Fazer / Metas:', { bold: true, sizeHalfPt: 22, color: pal.accentDark }),
          { spacingBefore: 120, spacingAfter: 80, borderLeftColor: pal.accent, indentLeft: 140 }
        ));
        item.tasks.forEach((t) => {
          const mark = t.done ? '☑ ' : '☐ ';
          bodyXmlParts.push(buildParagraphXml(
            buildRunXml(mark + (t.text || ''), { sizeHalfPt: 22, color: '1C1C1E' }),
            { spacingAfter: 60, indentLeft: 280 }
          ));
        });
      }

      // 5. Conteúdo Principal (Fundo Branco Limpo)
      const contentParas = htmlToDocxParagraphs(item.content || '', mediaList);
      if (contentParas.length > 0) {
        bodyXmlParts.push(...contentParas);
      } else if (!item.prayer) {
        bodyXmlParts.push(buildParagraphXml(
          buildRunXml('Nenhum texto adicional gravado.', { italic: true, sizeHalfPt: 22, color: '6B7280' }),
          { spacingAfter: 120 }
        ));
      }

      // 6. Anexos (imagens incluídas no documento + lista de documentos)
      if (Array.isArray(item.attachments) && item.attachments.length > 0) {
        bodyXmlParts.push(buildParagraphXml(
          buildRunXml('Anexos:', { bold: true, sizeHalfPt: 22, color: pal.accentDark }),
          { spacingBefore: 200, spacingAfter: 80 }
        ));
        item.attachments.forEach((att) => {
          if (att.isImage && att.dataUrl) {
            const reg = registerDataUrlImage(att.dataUrl, mediaList);
            if (reg) {
              bodyXmlParts.push(buildImageParagraphXml(reg.rId, reg.idx, 600, 420));
              bodyXmlParts.push(buildParagraphXml(
                buildRunXml(att.name || 'Imagem', { italic: true, sizeHalfPt: 18, color: '666666' }),
                { align: 'center', spacingAfter: 120 }
              ));
            }
          } else {
            bodyXmlParts.push(buildParagraphXml(
              buildRunXml('• ' + (att.name || 'Documento'), { sizeHalfPt: 20, color: '374151' }),
              { indentLeft: 240, spacingAfter: 60 }
            ));
          }
        });
      }

      // Quebra de página entre múltiplos registos
      if (idx < items.length - 1) {
        bodyXmlParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      }
    });

    // ── Montar ficheiros XML do pacote .docx (com docProps para 100% compatibilidade com Apple Pages) ──
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const docTitle = (items[0] && items[0].title) ? items[0].title : 'Documento ASCD';

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="gif" ContentType="image/gif"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

    const corePropsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"
                   xmlns:dc="http://purl.org/dc/elements/1.1/"
                   xmlns:dcterms="http://purl.org/dc/terms/"
                   xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${xmlEsc(docTitle)}</dc:title>
  <dc:creator>ASCD Notas</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>
</cp:coreProperties>`;

    const appPropsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>ASCD Notas</Application>
</Properties>`;

    const mediaRels = mediaList.map(m =>
      `  <Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.target}"/>`
    ).join('\n');

    const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
${mediaRels}
</Relationships>`;

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/>
        <w:color w:val="1C1C1E"/>
        <w:sz w:val="23"/>
        <w:szCs w:val="23"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="120" w:line="312" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
</w:styles>`;

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
            xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
            xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyXmlParts.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

    const zipEntries = [
      { name: '[Content_Types].xml', data: strToUtf8Bytes(contentTypesXml) },
      { name: '_rels/.rels', data: strToUtf8Bytes(rootRelsXml) },
      { name: 'docProps/core.xml', data: strToUtf8Bytes(corePropsXml) },
      { name: 'docProps/app.xml', data: strToUtf8Bytes(appPropsXml) },
      { name: 'word/_rels/document.xml.rels', data: strToUtf8Bytes(docRelsXml) },
      { name: 'word/styles.xml', data: strToUtf8Bytes(stylesXml) },
      { name: 'word/document.xml', data: strToUtf8Bytes(documentXml) }
    ];

    for (const m of mediaList) {
      zipEntries.push({ name: m.zipPath, data: m.bytes });
    }

    const zipBytes = buildZip(zipEntries);
    return new Blob([zipBytes], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
  }

  // ── 5. Native Apple Pages / Rich Text Format (.rtf) Generator ──
  // Formato nativo Apple (public.rtf): abre diretamente no Apple Pages no iPad
  // sem aparecer como "Documento Word", preservando cores do tema, formatação e acentos.
  function hexToRgbTuple(hexStr, fallback) {
    const h = hex6(hexStr, fallback);
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16)
    ];
  }

  function rtfEscape(str) {
    let out = '';
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code === 0x5C) out += '\\\\';
      else if (code === 0x7B) out += '\\{';
      else if (code === 0x7D) out += '\\}';
      else if (code === 0x0A) out += '\\line ';
      else if (code === 0x0D) continue;
      else if (code >= 32 && code <= 126) out += s[i];
      else if (code > 127) {
        const signed = code > 32767 ? code - 65536 : code;
        out += `\\u${signed}?`;
      }
    }
    return out;
  }

  function dataUrlToRtfPict(dataUrl) {
    const m = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
    if (!m) return '';
    const isPng = m[1].toLowerCase() === 'png';
    const bytes = base64ToUint8Array(m[2]);
    if (!bytes || !bytes.length) return '';
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i].toString(16);
      hex += b.length === 1 ? '0' + b : b;
    }
    const blip = isPng ? '\\pngblip' : '\\jpegblip';
    // Largura fixa confortável (~14cm = 7938 twips) mantendo proporção no Apple Pages
    return `{\\pard\\qc\\sb120\\sa120{\\pict${blip}\\picwgoal7938 ${hex}}\\par}\n`;
  }

  function htmlToRtfBlocks(html, defaultIndentTwips) {
    if (!html || typeof document === 'undefined') return '';
    const container = document.createElement('div');
    container.innerHTML = html;

    const blocks = [];
    let current = '';
    let currentAlign = '\\ql';
    const baseIndent = defaultIndentTwips || 0;

    function flush(extraIndent) {
      if (current.trim() !== '') {
        const li = baseIndent + (extraIndent || 0);
        blocks.push(`{\\pard${currentAlign}\\li${li}\\sb40\\sa140\\sl312\\slmult1\\f0\\fs23\\cf1 ${current}\\par}\n`);
        current = '';
        currentAlign = '\\ql';
      }
    }

    function walk(node, fmt) {
      if (!node) return;
      if (node.nodeType === 3) {
        const txt = (node.nodeValue || '').replace(/\u200B/g, '');
        if (txt !== '') {
          let prefix = '';
          if (fmt.bold) prefix += '\\b ';
          if (fmt.italic) prefix += '\\i ';
          if (fmt.underline) prefix += '\\ul ';
          if (fmt.sizeHalfPt) prefix += `\\fs${fmt.sizeHalfPt} `;
          if (fmt.colorIdx) prefix += `\\cf${fmt.colorIdx} `;
          if (fmt.hlIdx) prefix += `\\highlight${fmt.hlIdx} `;
          current += prefix ? `{${prefix}${rtfEscape(txt)}}` : rtfEscape(txt);
        }
        return;
      }
      if (node.nodeType !== 1) return;

      const tag = node.tagName.toLowerCase();
      if (tag === 'br') {
        current += '\\line ';
        return;
      }
      if (tag === 'img') {
        const pict = dataUrlToRtfPict(node.getAttribute('src') || '');
        if (pict) {
          flush(0);
          blocks.push(pict);
        }
        return;
      }

      const next = Object.assign({}, fmt);
      if (tag === 'b' || tag === 'strong') next.bold = true;
      if (tag === 'i' || tag === 'em') next.italic = true;
      if (tag === 'u') next.underline = true;

      if (node.style) {
        const fw = node.style.fontWeight;
        if (fw === 'bold' || parseInt(fw, 10) >= 600) next.bold = true;
        if (node.style.fontStyle === 'italic') next.italic = true;
        if ((node.style.textDecoration || '').includes('underline')) next.underline = true;
        const hlHex = detectHighlightHex(node.style.backgroundColor || node.style.background);
        if (hlHex === 'BBF7D0') next.hlIdx = 6;
        else if (hlHex === 'FEF08A') next.hlIdx = 7;
        else if (hlHex === 'FECDD3') next.hlIdx = 8;
        else if (hlHex === 'BAE6FD') next.hlIdx = 9;
        if (node.style.fontSize) {
          const px = parseFloat(node.style.fontSize);
          if (!isNaN(px) && px >= 8 && px <= 48) {
            next.sizeHalfPt = Math.round(px * 0.75 * 2);
          }
        }
      }

      const isBlock = ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'li', 'blockquote', 'figure', 'figcaption', 'pre'].includes(tag);
      if (isBlock) {
        flush(0);
        const ta = node.style && node.style.textAlign;
        if (ta === 'center') currentAlign = '\\qc';
        else if (ta === 'right') currentAlign = '\\qr';
        else if (ta === 'justify') currentAlign = '\\qj';
        else currentAlign = '\\ql';

        if (tag === 'h1') { next.bold = true; next.sizeHalfPt = 32; }
        else if (tag === 'h2') { next.bold = true; next.sizeHalfPt = 28; }
        else if (tag === 'h3' || tag === 'h4') { next.bold = true; next.sizeHalfPt = 24; }
        else if (tag === 'figcaption') { next.italic = true; next.sizeHalfPt = 18; next.colorIdx = 5; }

        if (tag === 'li') {
          current += rtfEscape('• ');
        }
      }

      for (let i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i], next);
      }

      if (isBlock) {
        flush(tag === 'li' ? 320 : 0);
      }
    }

    walk(container, { sizeHalfPt: 23, colorIdx: 1 });
    flush(0);
    return blocks.join('');
  }

  function generateRtfBlob(items, options) {
    const opts = options || {};
    const pal = opts.palette || { accent: '#8C231D', accentDark: '#6E1A15', tintBg: '#FAF3F2', border: '#E4CAC8' };
    const fallbackType = opts.typeName || '';
    const formatDateFn = typeof opts.formatDate === 'function' ? opts.formatDate : (d => d || '');

    const cAccent = hexToRgbTuple(pal.accent, '8C231D');
    const cAccentDark = hexToRgbTuple(pal.accentDark, '6E1A15');
    const cTint = hexToRgbTuple(pal.tintBg, 'FAF3F2');

    // Color table:
    // 1: #1C1C1E (texto), 2: accent, 3: accentDark, 4: tintBg, 5: #666666 (cinza),
    // 6: #BBF7D0 (verde), 7: #FEF08A (amarelo), 8: #FECDD3 (vermelho), 9: #BAE6FD (azul), 10: #FFFFFF (branco)
    const colorTable = [
      '{\\colortbl;',
      '\\red28\\green28\\blue30;',
      `\\red${cAccent[0]}\\green${cAccent[1]}\\blue${cAccent[2]};`,
      `\\red${cAccentDark[0]}\\green${cAccentDark[1]}\\blue${cAccentDark[2]};`,
      `\\red${cTint[0]}\\green${cTint[1]}\\blue${cTint[2]};`,
      '\\red102\\green102\\blue102;',
      '\\red187\\green247\\blue208;',
      '\\red254\\green240\\blue138;',
      '\\red254\\green205\\blue211;',
      '\\red186\\green230\\blue253;',
      '\\red255\\green255\\blue255;',
      '}'
    ].join('');

    const bodyParts = [];

    items.forEach((item, idx) => {
      const titleText = item.title || 'Anotação ASCD';
      bodyParts.push(
        `{\\pard\\ql\\sb0\\sa160\\brdrb\\brdrs\\brdrw24\\brsp60\\brdrcf2\\f0\\b\\fs36\\cf3 ${rtfEscape(titleText)}\\par}\n`
      );

      // Metadados limpos (sem repetir Tipo / Categoria)
      const dateStr = item.date ? formatDateFn(item.date) : new Date().toLocaleDateString('pt-PT');
      const label = item.category || item.type || fallbackType;
      const metaLines = [];
      if (label) {
        metaLines.push(`{\\b\\cf3 ${rtfEscape(label)}}   •   {\\b Data:} ${rtfEscape(dateStr)}`);
      } else {
        metaLines.push(`{\\b Data:} ${rtfEscape(dateStr)}`);
      }
      if (item.preacher) metaLines.push(`{\\b Pregador / Orador:} ${rtfEscape(item.preacher)}`);
      if (item.passage) metaLines.push(`{\\b Passagem Bíblica:} ${rtfEscape(item.passage)}`);
      if (item.verse) metaLines.push(`{\\b Passagem / Tema:} ${rtfEscape(item.verse)}`);

      bodyParts.push(
        `{\\pard\\ql\\li140\\sb60\\sa200\\brdrl\\brdrs\\brdrw36\\brsp100\\brdrcf2\\cbpat4\\f0\\fs20\\cf1 ${metaLines.join('\\line ')}\\par}\n`
      );

      // Devocional (Diário)
      if (item.prayer && String(item.prayer).replace(/<[^>]*>/g, '').trim()) {
        bodyParts.push(
          `{\\pard\\ql\\li140\\sb120\\sa80\\brdrl\\brdrs\\brdrw36\\brsp100\\brdrcf2\\f0\\b\\fs22\\cf3 Devocional:\\par}\n`
        );
        bodyParts.push(htmlToRtfBlocks(item.prayer, 140));
      }

      // Tarefas / Metas (Diário)
      if (Array.isArray(item.tasks) && item.tasks.length > 0) {
        bodyParts.push(
          `{\\pard\\ql\\li140\\sb120\\sa80\\brdrl\\brdrs\\brdrw36\\brsp100\\brdrcf2\\f0\\b\\fs22\\cf3 O que Fazer / Metas:\\par}\n`
        );
        item.tasks.forEach((t) => {
          const mark = t.done ? '[X] ' : '[ ] ';
          bodyParts.push(
            `{\\pard\\ql\\li280\\sb20\\sa60\\f0\\fs22\\cf1 ${rtfEscape(mark + (t.text || ''))}\\par}\n`
          );
        });
      }

      // Conteúdo Principal (Fundo Branco Limpo)
      const contentRtf = htmlToRtfBlocks(item.content || '', 0);
      if (contentRtf.trim()) {
        bodyParts.push(contentRtf);
      } else if (!item.prayer) {
        bodyParts.push(`{\\pard\\ql\\sa120\\f0\\i\\fs22\\cf5 ${rtfEscape('Nenhum texto adicional gravado.')}\\par}\n`);
      }

      // Anexos
      if (Array.isArray(item.attachments) && item.attachments.length > 0) {
        bodyParts.push(`{\\pard\\ql\\sb180\\sa80\\f0\\b\\fs22\\cf3 Anexos:\\par}\n`);
        item.attachments.forEach((att) => {
          if (att.isImage && att.dataUrl) {
            const pict = dataUrlToRtfPict(att.dataUrl);
            if (pict) {
              bodyParts.push(pict);
              bodyParts.push(`{\\pard\\qc\\sa120\\f0\\i\\fs18\\cf5 ${rtfEscape(att.name || 'Imagem')}\\par}\n`);
            }
          } else {
            bodyParts.push(`{\\pard\\ql\\li240\\sa60\\f0\\fs20\\cf1 ${rtfEscape('• ' + (att.name || 'Documento'))}\\par}\n`);
          }
        });
      }

      if (idx < items.length - 1) {
        bodyParts.push('\\page\n');
      }
    });

    const rtf = [
      '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2709\\uc1',
      '{\\fonttbl\\f0\\froman\\fcharset0 Georgia;}',
      colorTable,
      '\\paperw11906\\paperh16838\\margl1134\\margr1134\\margt1134\\margb1134',
      '\\vieww11906\\viewh16838\\viewkind1',
      bodyParts.join(''),
      '}'
    ].join('\n');

    return new Blob([rtf], { type: 'text/rtf;charset=utf-8' });
  }

  global.ASCD_DocxExport = {
    generateDocxBlob,
    generateRtfBlob,
    buildZip
  };
})(typeof window !== 'undefined' ? window : globalThis);
