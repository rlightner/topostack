export interface InstalledFontFace {
  family: string;
  style: string;
  fullName: string;
  postscriptName: string;
  blob(): Promise<Blob>;
}

function fontHost() {
  return typeof window === "undefined"
    ? undefined
    : window as Window & { queryLocalFonts?: () => Promise<InstalledFontFace[]> };
}

export function canListInstalledFonts(): boolean {
  return typeof fontHost()?.queryLocalFonts === "function";
}

/** Call directly from the button that requests access, before loading an async module. */
export async function listInstalledFonts(): Promise<InstalledFontFace[]> {
  const faces = await fontHost()?.queryLocalFonts?.();
  const unique = new Map((faces ?? []).map((face) => [face.postscriptName, face]));
  return [...unique.values()].sort((a, b) => a.family.localeCompare(b.family) || a.fullName.localeCompare(b.fullName));
}

export function installedFontFamilies(faces: readonly InstalledFontFace[], query: string) {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, InstalledFontFace[]>();
  for (const face of faces) {
    const names = `${face.family} ${face.style} ${face.fullName}`.toLocaleLowerCase();
    if (!words.every((word) => names.includes(word))) continue;
    const family = groups.get(face.family);
    if (family) family.push(face);
    else groups.set(face.family, [face]);
  }
  const regular = /^(regular|normal|roman|book)$/i;
  return Array.from(groups, ([family, matches]) => ({
    family,
    faces: matches.sort((a, b) => Number(regular.test(b.style)) - Number(regular.test(a.style))),
  }));
}

const WEIGHTS: [RegExp, number][] = [
  [/thin|hairline/, 100], [/(extra|ultra)light/, 200], [/(semi|demi)bold/, 600],
  [/(extra|ultra)bold/, 800], [/black|heavy/, 900], [/light/, 300], [/medium/, 500], [/bold/, 700],
];

/** A browser sample of the installed family and style. */
export function installedFontSample(face: InstalledFontFace) {
  const style = face.style.toLowerCase().replace(/[\s-]/g, "");
  return {
    family: `"${face.family.replace(/["\\]/g, "\\$&")}", sans-serif`,
    weight: WEIGHTS.find(([name]) => name.test(style))?.[1] ?? 400,
    style: /italic|oblique/.test(style) ? "italic" : "normal",
  };
}
