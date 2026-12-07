import { withBase } from "./base-path";

const CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  CRC_TABLE[index] = crc >>> 0;
}

type ZipEntry = { name: string; data: Uint8Array; method: number };

function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function concat(parts: Uint8Array[]) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function deflateRaw(data: Uint8Array) {
  const stream = new CompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  await writer.write(data as BufferSource);
  await writer.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

async function inflateRaw(data: Uint8Array) {
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  await writer.write(data as BufferSource);
  await writer.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

function readZip(bytes: Uint8Array): { name: string; payload: Uint8Array; method: number }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let index = bytes.length - 22; index >= 0; index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error("압축 파일을 읽지 못했습니다.");
  const count = view.getUint16(eocd + 10, true);
  let pointer = view.getUint32(eocd + 16, true);
  const entries: { name: string; payload: Uint8Array; method: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(pointer, true) !== 0x02014b50) throw new Error("압축 파일을 읽지 못했습니다.");
    const method = view.getUint16(pointer + 10, true);
    const size = view.getUint32(pointer + 20, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    const local = view.getUint32(pointer + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength));
    const localName = view.getUint16(local + 26, true);
    const localExtra = view.getUint16(local + 28, true);
    const start = local + 30 + localName + localExtra;
    entries.push({ name, payload: bytes.subarray(start, start + size), method });
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function writeZip(entries: ZipEntry[]) {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name);
    const payload = entry.method === 8 ? await deflateRaw(entry.data) : entry.data;
    const crc = crc32(entry.data);
    const local = new Uint8Array(30 + name.length + payload.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x800, true);
    view.setUint16(8, entry.method, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, payload.length, true);
    view.setUint32(22, entry.data.length, true);
    view.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(payload, 30 + name.length);
    locals.push(local);
    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x800, true);
    centralView.setUint16(10, entry.method, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, payload.length, true);
    centralView.setUint32(24, entry.data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length;
  }
  const centralBytes = concat(centrals);
  const eocd = new Uint8Array(22);
  const end = new DataView(eocd.buffer);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralBytes.length, true);
  end.setUint32(16, offset, true);
  return concat([...locals, centralBytes, eocd]);
}

function xmlEscape(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function paragraph(text: string, title: boolean) {
  const size = title ? "32" : "22";
  const bold = title ? "<w:b/>" : "";
  return `<w:p><w:r><w:rPr><w:rFonts w:ascii="Malgun Gothic" w:eastAsia="Malgun Gothic" w:hAnsi="Malgun Gothic"/>${bold}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`;
}

function docxDocument(bodyText: string) {
  const lines = bodyText.replace(/\r\n/g, "\n").split("\n");
  const body = lines.map((line) => paragraph(line, line.startsWith("제목:"))).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

const DOCX_FILES: Record<string, string> = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  "word/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Malgun Gothic" w:eastAsia="Malgun Gothic" w:hAnsi="Malgun Gothic"/><w:sz w:val="22"/></w:rPr></w:style></w:styles>`,
};

export async function buildDocx(bodyText: string) {
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = Object.entries(DOCX_FILES).map(([name, xml]) => ({ name, data: encoder.encode(xml), method: 8 }));
  entries.push({ name: "word/document.xml", data: encoder.encode(docxDocument(bodyText)), method: 8 });
  return new Blob([await writeZip(entries)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

function fillHwpxXml(xml: string, bodyText: string) {
  const lines = bodyText.replace(/\r\n/g, "\n").split("\n").map((line) => xmlEscape(line) || " ");
  let next = xml.replace("[[BODY]]", lines[0] || " ");
  if (lines.length > 1 && next.includes("</hs:sec>")) {
    const extra = lines
      .slice(1)
      .map(
        (line, index) =>
          `<hp:p id="${index + 2}" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0"><hp:t>${line}</hp:t></hp:run><hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="1000" textheight="1000" baseline="850" spacing="600" horzpos="0" horzsize="42520" flags="393216"/></hp:linesegarray></hp:p>`,
      )
      .join("");
    next = next.replace("</hs:sec>", `${extra}</hs:sec>`);
  }
  return next.replaceAll("[[BODY]]", "").replaceAll("[[TITLE]]", "").replaceAll("[[SENDER]]", "");
}

export async function buildHwpx(bodyText: string, template?: ArrayBuffer) {
  const source = template ?? (await (await fetch(withBase("/templates/gongmun-result.hwpx"))).arrayBuffer());
  const packed = readZip(new Uint8Array(source));
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [];
  for (const entry of packed) {
    const method = entry.method === 0 ? 0 : 8;
    let data = entry.method === 8 ? await inflateRaw(entry.payload) : entry.payload;
    if (entry.name !== "mimetype" && entry.name.endsWith(".txt")) {
      data = encoder.encode(bodyText);
    } else if (entry.name.endsWith(".xml") || entry.name.endsWith(".hpf")) {
      const text = new TextDecoder().decode(data);
      if (text.includes("[[")) data = encoder.encode(fillHwpxXml(text, bodyText));
    }
    if (entry.name !== "mimetype") {
      const text = new TextDecoder().decode(data);
      if (text.includes("[[BODY]]") || text.includes("[[TITLE]]") || text.includes("[[SENDER]]")) {
        throw new Error("공문 서식의 자리표시자가 남았습니다.");
      }
    }
    entries.push({ name: entry.name, data, method: entry.name === "mimetype" ? 0 : method });
  }
  entries.sort((a, b) => (a.name === "mimetype" ? -1 : b.name === "mimetype" ? 1 : 0));
  return new Blob([await writeZip(entries)], { type: "application/hwp+zip" });
}

export async function zipText(blob: Blob, name: string) {
  const entries = readZip(new Uint8Array(await blob.arrayBuffer()));
  const entry = entries.find((item) => item.name === name);
  if (!entry) throw new Error(`${name} 파일이 없습니다.`);
  const data = entry.method === 8 ? await inflateRaw(entry.payload) : entry.payload;
  return new TextDecoder().decode(data);
}
