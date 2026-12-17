import { fontEntry, isLocalFont, isFontLoaded, projectFonts, registerFontSource, type ProjectFontAttachment, type LocalFontId, type ProjectConfigV1 } from "@topostack/core";
import { createStore, get, keys, setMany } from "idb-keyval";
import type opentype from "opentype.js";

const store = createStore("topostack-fonts", "faces");
const MAX_FONT_BYTES = 5 * 1024 * 1024;
const CHANGE = "topostack-fonts-changed";

async function parseFace(bytes: ArrayBuffer) {
  if (bytes.byteLength < 12 || bytes.byteLength > MAX_FONT_BYTES) throw new Error("Choose a font file up to 5 MB.");
  const signature = new DataView(bytes).getUint32(0);
  if (signature !== 0x00010000 && signature !== 0x4F54544F) throw new Error("Choose a static .ttf or .otf font.");
  let font: ReturnType<typeof opentype.parse>;
  try {
    font = (await import("opentype.js")).default.parse(bytes);
  } catch {
    throw new Error("This font file could not be read.");
  }
  if (font.tables.fvar) throw new Error("Choose a static font file. Variable fonts are not supported.");
  const family = font.getEnglishName("preferredFamily") ?? font.getEnglishName("fontFamily");
  const name = font.getEnglishName("fullName") ?? family;
  const capHeight = font.tables.os2?.sCapHeight || font.charToGlyph("H").getBoundingBox().y2 || font.ascender;
  if (!family || !name || !Number.isFinite(capHeight) || capHeight <= 0 || !Number.isFinite(font.unitsPerEm) || font.unitsPerEm <= 0) {
    throw new Error("This font is missing its name or outline metrics.");
  }
  return { font, family, name, capHeight };
}

async function fontId(bytes: ArrayBuffer, name: string): Promise<LocalFontId> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  let label = "";
  for (const character of name.trim().toWellFormed()) {
    const encoded = encodeURIComponent(character);
    if (label.length + encoded.length > 320) break;
    label += encoded;
  }
  const id = `local:${hash}:${label}`;
  if (!isLocalFont(id)) throw new Error("This font does not have a usable name.");
  return id;
}

function register(id: LocalFontId, { font, family, capHeight }: Awaited<ReturnType<typeof parseFace>>): void {
  const glyphs = new Map<string, [number, string]>();
  const glyphData = (character: string): [number, string] | undefined => {
    const cached = glyphs.get(character);
    if (cached) return cached;
    const index = font.charToGlyphIndex(character);
    if (!index && character !== "?") return undefined;
    const glyph = font.glyphs.get(index);
    // OpenType paths are baseline-relative and y-up, just like TopoStack's stored outlines.
    const path = glyph.path.commands.map(({ type, x, y, x1, y1, x2, y2 }) => {
      if (type === "Z") return type;
      const coordinates = [x, y];
      if (type === "C") coordinates.unshift(x1, y1, x2, y2);
      if (type === "Q") coordinates.unshift(x1, y1);
      return type + coordinates.map((value) => Math.round(value ?? 0)).join(" ");
    }).join("");
    const result: [number, string] = [glyph.advanceWidth ?? 0, path];
    glyphs.set(character, result);
    return result;
  };
  const { os2, post } = font.tables;
  registerFontSource({
    id, kind: "outline", unitsPerEm: font.unitsPerEm, capHeight, descender: Math.min(0, font.descender),
  }, glyphData, (first, second) => {
    const left = font.charToGlyphIndex(first);
    const right = font.charToGlyphIndex(second);
    return left && right ? font.getKerningValue(left, right) : 0;
  }, { family, weight: os2?.usWeightClass, italic: Boolean(post?.italicAngle || ((os2?.fsSelection ?? 0) & 1)) });
}

async function prepare(bytes: ArrayBuffer) {
  const face = await parseFace(bytes);
  return { id: await fontId(bytes, face.name), face, bytes };
}

async function save(fonts: Awaited<ReturnType<typeof prepare>>[]): Promise<void> {
  await setMany(fonts.map(({ id, bytes }) => [id, bytes]), store);
  fonts.forEach(({ id, face }) => register(id, face));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE));
}

export async function importLocalFont(file: Blob, expected?: readonly LocalFontId[]): Promise<LocalFontId> {
  if (file.size > MAX_FONT_BYTES) throw new Error("Choose a font file up to 5 MB.");
  const font = await prepare(await file.arrayBuffer());
  if (expected && !expected.includes(font.id)) throw new Error("This font does not match any of the missing faces.");
  await save([font]);
  return font.id;
}

export async function loadLocalFont(id: LocalFontId): Promise<void> {
  if (isFontLoaded(id)) return;
  const bytes = await get<ArrayBuffer>(id, store);
  if (!bytes) throw new Error(`Import the ${fontEntry(id).name} font file to use it in this project.`);
  register(id, await parseFace(bytes));
}

export function watchLocalFonts(update: (fonts: LocalFontId[]) => void): () => void {
  let current = true;
  const refresh = () => void Promise.resolve().then(() => keys(store)).then((ids) => {
    if (current) update(ids.filter(isLocalFont).sort((a, b) => fontEntry(a).name.localeCompare(fontEntry(b).name)));
  }).catch(() => { if (current) update([]); });
  refresh();
  window.addEventListener(CHANGE, refresh);
  window.addEventListener("focus", refresh);
  return () => {
    current = false;
    window.removeEventListener(CHANGE, refresh);
    window.removeEventListener("focus", refresh);
  };
}

export async function projectFontFiles(project: ProjectConfigV1): Promise<ProjectFontAttachment[]> {
  return Promise.all(projectFonts(project, true).filter(isLocalFont).map(async (id) => {
    const bytes = await get<ArrayBuffer>(id, store);
    if (!bytes) throw new Error(`Import the ${fontEntry(id).name} font before including it in the project file.`);
    return { id, data: new Uint8Array(bytes).toBase64() };
  }));
}

export async function restoreProjectFonts(files: unknown[], project: ProjectConfigV1): Promise<void> {
  const wanted = new Set(projectFonts(project, true).filter(isLocalFont));
  const fonts = [];
  for (const value of files) {
    const attachment = value as Partial<ProjectFontAttachment> | null;
    if (!attachment || !isLocalFont(attachment.id) || !wanted.delete(attachment.id)) continue;
    if (typeof attachment.data !== "string" || attachment.data.length > Math.ceil(MAX_FONT_BYTES / 3) * 4) {
      throw new Error("A font in this project file exceeds the 5 MB font limit.");
    }
    const font = await prepare(Uint8Array.fromBase64(attachment.data).buffer);
    if (font.id !== attachment.id) throw new Error("A font in this project file does not match the selected face.");
    fonts.push(font);
  }
  if (fonts.length) await save(fonts);
}
