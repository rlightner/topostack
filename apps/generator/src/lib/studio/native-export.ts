import type { AsyncZippable } from "fflate";
import { zipBlob } from "./zip-blob";
import { projectSettingsBlob, type ExportFile, type FabricationPackageV1, type ProjectFontAttachment, type ProjectConfigV1 } from "@topostack/core";
import type { UserChartBathymetryV1 } from "@topostack/data-contracts/chart-bathymetry";

export interface DownloadSettings {
  editableSvg?: ExportFile;
  includeFonts?: boolean;
}

export type DownloadOption = "all" | "master" | "editable" | "panels" | "engravings" | "paint" | "acrylic" | "airspace" | "assembly" | "lightburn" | "lightburn-pages" | "xtool" | "project";

export interface PreparedDownload {
  blob: Blob;
  filename: string;
  fileCount: number;
}

function archiveFilename(masterFilename: string, suffix = "project-files"): string {
  const base = masterFilename
    .replace(/-(?:master|engraving)\.svg$/i, "")
    .replace(/\.[^.]+$/, "");
  return `${base || "topostack-project"}-${suffix}.zip`;
}

/** Build one browser download containing every fabrication file. */
export async function prepareProjectDownload(output: FabricationPackageV1): Promise<PreparedDownload> {
  const [only] = output.files;
  if (only && output.files.length === 1) {
    return { ...only, fileCount: 1 };
  }

  const entries: AsyncZippable = {};
  await Promise.all(output.files.map(async (file) => {
    entries[file.filename] = new Uint8Array(await file.blob.arrayBuffer());
  }));

  return {
    filename: archiveFilename(output.master.filename),
    blob: await zipBlob(entries),
    fileCount: output.files.length,
  };
}

export function startBrowserDownload(download: PreparedDownload): void {
  const url = URL.createObjectURL(download.blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = download.filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * Settings can be saved before terrain has been generated, then imported later.
 * Traced depth charts travel with the file: they live only in the browser that
 * made them, so a project without them would open with plain survey depths.
 */
export function prepareProjectSettings(project: ProjectConfigV1, charts: readonly UserChartBathymetryV1[] = [], fonts: readonly ProjectFontAttachment[] = []): PreparedDownload {
  const base = project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "topostack";
  return {
    filename: `${base}-project.json`,
    blob: projectSettingsBlob(project, charts, fonts),
    fileCount: 1,
  };
}

// The generated part of a wood panel filename, after removing the project prefix so
// project names cannot affect selection. Panels are one layer, several layers,
// or a nested stock sheet; a work-area split appends the seam cell ("-a1", or
// "-a1-2" for a piece shipped on its own sheet). Clear acrylic pieces are cut
// from different stock and never belong in a wood bundle.
const PANEL_NAME = String.raw`^-(?:layer-\d+|panel-\d+-layers-[\d-]+|sheet-\d+)(?:-[a-z]\d+(?:-\d+)?)?`;
const PANEL_FILE = new RegExp(`${PANEL_NAME}\\.svg$`);
const ENGRAVING_FILE = new RegExp(`${PANEL_NAME}-engrave\\.svg$`);
// A paint stencil is the panel filename plus its region kind.
const PAINT_FILE = new RegExp(`${PANEL_NAME}-paint-[a-z-]+\\.svg$`);

export async function prepareSelectedDownload(output: FabricationPackageV1, option: Exclude<DownloadOption, "project" | "editable">): Promise<PreparedDownload> {
  if (option === "lightburn-pages" || option === "xtool") {
    const { preparePanelProject } = await import("./panel-project");
    return preparePanelProject(output, option);
  }
  if (option === "all") return prepareProjectDownload(output);
  if (option === "master") return { ...output.master, fileCount: 1 };
  const base = output.master.filename.replace(/-(?:master|engraving)\.svg$/i, "");
  const files = output.files.filter((file) => {
    const suffix = file.filename.startsWith(base) ? file.filename.slice(base.length) : "";
    // LightBurn projects are added to the package by `withLightBurnProjects` before selection.
    if (option === "lightburn") return file.filename.endsWith(".lbrn2");
    if (option === "assembly") return file.filename.endsWith("-assembly-guide.html");
    if (option === "engravings") return ENGRAVING_FILE.test(suffix);
    if (option === "paint") return PAINT_FILE.test(suffix);
    // Acrylic panels are named after the wood layer they fill ("-acrylic-03",
    // "-acrylic-03-w1" for an insert on its own panel) or numbered as stock sheets.
    if (option === "acrylic") return /^-acrylic-(?:\d+(?:-w\d+(?:-\d+)?)?|sheet-\d+|master)(?:-engrave)?\.svg$/.test(suffix);
    // Airspace panels are named by tint and level ("-airspace-blue-02", "-airspace-blue-02-a3-1" for a
    // piece on its own panel), with a master per tint and the backing sheet the rods stand on.
    if (option === "airspace") return /^-airspace-(?:(?:clear|blue|magenta)-(?:\d+(?:-a\d+-\d+)?|master)(?:-engrave)?|backing(?:-[a-z]?\d+(?:-\d+)?)?)\.svg$/.test(suffix);
    return PANEL_FILE.test(suffix);
  });
  const [first] = files;
  if (!first) throw new Error(option === "paint" ? "No panel has visible water to paint, so there are no paint templates."
    : option === "acrylic" ? "No lake became an acrylic insert, so there are no acrylic files."
    : option === "airspace" ? "No airspace was built for this area, so there are no airspace files."
    : option === "lightburn" ? "There is no artwork to convert into a LightBurn project." : "This export is not available for the current output type.");
  // A single project (a flat engraving) opens straight from the download.
  if (option === "assembly" || (option === "lightburn" && files.length === 1)) return { ...first, fileCount: 1 };
  // Keep fabrication instructions and source credits with panel bundles.
  files.push(...output.files.filter((file) => file.filename === "README.txt" || file.filename === "ATTRIBUTION.txt"));
  const download = await prepareProjectDownload({ ...output, files });
  const suffix = { panels: "cut-panels", engravings: "engraving-panels", paint: "paint-templates", acrylic: "acrylic-inserts", airspace: "airspace", lightburn: "lightburn" }[option];
  return { ...download, filename: download.blob.type === "application/zip" ? archiveFilename(output.master.filename, suffix) : download.filename };
}
