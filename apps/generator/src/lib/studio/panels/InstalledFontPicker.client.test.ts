import { mount, tick, unmount } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import InstalledFontPicker from "./InstalledFontPicker.svelte";

const importLocalFont = vi.hoisted(() => vi.fn());
vi.mock("$lib/domain/local-fonts", () => ({ importLocalFont }));

describe("installed font picker", () => {
  let component: ReturnType<typeof mount> | undefined;
  const original = Object.getOwnPropertyDescriptor(window, "queryLocalFonts");

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
    HTMLDialogElement.prototype.close ??= function () { this.open = false; this.dispatchEvent(new Event("close")); };
  });

  afterEach(async () => {
    if (component) await unmount(component);
    component = undefined;
    if (original) Object.defineProperty(window, "queryLocalFonts", original);
    else Reflect.deleteProperty(window, "queryLocalFonts");
    vi.resetAllMocks();
  });

  async function render(queryLocalFonts?: () => Promise<unknown>, showSources = false) {
    Object.defineProperty(window, "queryLocalFonts", { configurable: true, value: queryLocalFonts });
    const target = document.createElement("div");
    const onUse = vi.fn();
    const onChooseFile = vi.fn();
    component = mount(InstalledFontPicker, { target, props: { onUse, onChooseFile, showSources } });
    await tick();
    const button = (name: string) => [...target.querySelectorAll("button")].find((item) => item.textContent?.trim() === name);
    return { target, onUse, onChooseFile, button };
  }

  it("lists faces on request and reads only the face confirmed with Use font", async () => {
    const font = new Blob(["selected-face"]);
    const regular = { family: "Example Sans", style: "Regular", fullName: "Example Sans", postscriptName: "ExampleSans", blob: vi.fn() };
    const italic = { family: "Example Sans", style: "Italic", fullName: "Example Sans Italic", postscriptName: "ExampleSans-Italic", blob: vi.fn(async () => font) };
    const other = { family: "Other Serif", style: "Italic", fullName: "Other Serif Italic", postscriptName: "OtherSerif-Italic", blob: vi.fn() };
    const query = vi.fn(async () => [italic, other, regular, italic]);
    const id = `local:${"f".repeat(64)}:Example%20Sans%20Italic`;
    importLocalFont.mockResolvedValue(id);
    const { target, onUse, button } = await render(query);
    expect(query).not.toHaveBeenCalled();

    button("Fonts from this computer")!.click();
    await vi.waitFor(() => expect(target.querySelector("summary")?.textContent).toBe("Example Sans"));
    expect(query).toHaveBeenCalledOnce();
    const search = target.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = "sans italic";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await tick();
    const choices = target.querySelectorAll<HTMLButtonElement>(".installed-font-face");
    expect(choices).toHaveLength(1);

    choices[0]!.click();
    await tick();
    expect(italic.blob).not.toHaveBeenCalled();
    expect(onUse).not.toHaveBeenCalled();

    button("Use font")!.click();
    await vi.waitFor(() => expect(onUse).toHaveBeenCalledWith(id));
    expect(italic.blob).toHaveBeenCalledOnce();
    expect(regular.blob).not.toHaveBeenCalled();
    expect(other.blob).not.toHaveBeenCalled();
    expect(importLocalFont).toHaveBeenCalledWith(font, undefined);
  });

  it("offers a font file when browser access is denied", async () => {
    const { target, onChooseFile, button } = await render(async () => { throw new DOMException("Permission denied", "NotAllowedError"); });
    button("Fonts from this computer")!.click();
    await vi.waitFor(() => expect(target.querySelector('[role="alert"]')?.textContent).toContain("You can still choose a font file."));
    button("Import font…")!.click();
    expect(onChooseFile).toHaveBeenCalledOnce();
  });

  it("hides the installed font control when the browser does not expose the API", async () => {
    const { button } = await render();
    expect(button("Fonts from this computer")).toBeUndefined();
  });

  it("keeps font file import available without requesting access to installed fonts", async () => {
    const queryLocalFonts = vi.fn(async () => []);
    const { button, onChooseFile } = await render(queryLocalFonts, true);
    button("Add font")!.click();
    await tick();
    expect(queryLocalFonts).not.toHaveBeenCalled();
    button("Import font…")!.click();
    expect(onChooseFile).toHaveBeenCalledOnce();
    expect(queryLocalFonts).not.toHaveBeenCalled();
  });

  it("uses the file chooser directly where there is no browser font API", async () => {
    const { button, onChooseFile } = await render(undefined, true);
    expect(button("Fonts from this computer")).toBeUndefined();
    button("Add font")!.click();
    expect(onChooseFile).toHaveBeenCalledOnce();
  });
});
