import { PLACED_TEXT_PREFIX, fontEntry, renderEditableSvg, type ExportFile, type GeometryIRV1, type ProjectConfigV1, type SheetNestPlanV1 } from "@topostack/core";

export interface EditableSvgSource {
  geometry: GeometryIRV1;
  project: ProjectConfigV1;
  sheetPlan?: SheetNestPlanV1;
}

export interface EditableSvgCheck {
  file: ExportFile;
  textCount: number;
  issues: { id: string; label: string; advice: string }[];
}

/** Check the rendered SVG itself, including clipping and the selected sheet layout. */
export function checkEditableSvg({ geometry, project, sheetPlan }: EditableSvgSource): EditableSvgCheck {
  const { filename, svg } = renderEditableSvg(geometry, project, sheetPlan);
  const mapText = (project.placedText ?? []).filter((item) => item.text.trim());
  const markingIds = mapText.map((item) => PLACED_TEXT_PREFIX + item.id).sort((a, b) => b.length - a.length);
  const marks = new Map<string, Set<string>>();
  let textCount = 0;
  // TopoStack writes the id as the first attribute on both elements.
  for (const [, tag, id] of svg.matchAll(/<(text|path) id="([^"]+)"/g)) {
    if (tag === "text") textCount += 1;
    const marking = id!.startsWith("plaque-line-") ? "title"
      : id!.startsWith(PLACED_TEXT_PREFIX) ? markingIds.find((key) => id === key || id!.startsWith(key + "-")) : undefined;
    if (!marking) continue;
    const tags = marks.get(marking) ?? new Set<string>();
    tags.add(tag!);
    marks.set(marking, tags);
  }
  const labels = mapText.map((item) => ({ id: PLACED_TEXT_PREFIX + item.id, label: item.text.trim(), font: item.font ?? project.textStyle.font }));
  if (project.plaque?.enabled && project.plaque.text.trim()) labels.unshift({ id: "title", label: "Title", font: project.plaque.font ?? project.textStyle.font });
  const issues = labels.flatMap(({ id, label, font }) => {
    const tags = marks.get(id);
    if (tags?.has("text") && !tags.has("path")) return [];
    const advice = !tags ? "Missing from the SVG. Check that it fits on the material."
      : fontEntry(font).kind !== "outline" ? "Exported as paths. Choose an outline or installed font to edit the lettering."
        : "Contains paths. Move the label onto one clear surface, away from seams and cutouts.";
    return [{ id, label, advice }];
  });
  return { file: { filename, blob: new Blob([svg], { type: "image/svg+xml" }) }, textCount, issues };
}
