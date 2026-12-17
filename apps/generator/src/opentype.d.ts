declare module "opentype.js" {
  interface Command {
    type: "M" | "L" | "C" | "Q" | "Z";
    x?: number;
    y?: number;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
  }

  interface Glyph {
    advanceWidth?: number;
    path: { commands: Command[] };
    getBoundingBox(): { y2: number };
  }

  interface Font {
    unitsPerEm: number;
    ascender: number;
    descender: number;
    tables: {
      fvar?: object;
      os2?: { sCapHeight?: number; fsSelection?: number; usWeightClass?: number };
      post?: { italicAngle?: number };
    };
    getEnglishName(name: string): string | undefined;
    charToGlyph(character: string): Glyph;
    charToGlyphIndex(character: string): number;
    glyphs: { get(index: number): Glyph };
    getKerningValue(left: number, right: number): number;
  }

  const opentype: { parse(bytes: ArrayBuffer): Font };
  export default opentype;
}
