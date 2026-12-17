<script lang="ts">
  import { flushSync, onMount, tick } from "svelte";
  import { Button, IconButton } from "@loidolt/theme-svelte";
  import { Plus, Search, X } from "@lucide/svelte";
  import type { LocalFontId } from "@topostack/core";
  import { canListInstalledFonts, installedFontFamilies, installedFontSample, listInstalledFonts, type InstalledFontFace } from "$lib/domain/installed-fonts";
  import { t } from "$lib/i18n/i18n.svelte";

  let { onUse, onChooseFile, expected, showSources = false, importing = false }: {
    onUse: (font: LocalFontId) => void;
    onChooseFile: () => void;
    expected?: readonly LocalFontId[];
    showSources?: boolean;
    importing?: boolean;
  } = $props();

  const id = $props.id();
  let supported = $state(false);
  let dialog = $state<HTMLDialogElement>();
  let search = $state<HTMLInputElement>();
  let choosingSource = $state(false);
  let faces = $state.raw<InstalledFontFace[]>([]);
  let selected = $state.raw<InstalledFontFace>();
  let query = $state("");
  let reading = $state(false);
  let usingFont = $state(false);
  let accessError = $state(false);
  let importError = $state("");
  let request = 0;
  const groups = $derived(installedFontFamilies(faces, query));

  onMount(() => {
    supported = canListInstalledFonts();
    return () => { request++; };
  });

  function openPicker() {
    if (!supported) {
      onChooseFile();
      return;
    }
    flushSync(() => { choosingSource = showSources; });
    dialog?.showModal();
    if (!choosingSource) void readFonts();
  }

  async function readFonts() {
    choosingSource = false;
    const current = ++request;
    query = "";
    selected = undefined;
    faces = [];
    accessError = false;
    importError = "";
    reading = true;
    try {
      const installed = await listInstalledFonts();
      if (current === request) faces = installed;
    } catch {
      if (current === request) accessError = true;
    } finally {
      if (current === request) {
        reading = false;
        await tick();
        search?.focus();
      }
    }
  }

  function select(face: InstalledFontFace) {
    selected = face;
    importError = "";
  }

  function chooseFile() {
    dialog?.close();
    onChooseFile();
  }

  async function useSelected() {
    if (!selected || usingFont) return;
    usingFont = true;
    importError = "";
    const current = request;
    try {
      const blob = await selected.blob();
      if (current !== request) return;
      const { importLocalFont } = await import("$lib/domain/local-fonts");
      const font = await importLocalFont(blob, expected);
      if (current === request) {
        dialog?.close();
        onUse(font);
      }
    } catch (error) {
      if (current === request) importError = error instanceof Error ? error.message : t("labels.importFontFailed");
    } finally {
      usingFont = false;
    }
  }
</script>

{#snippet faceRow(face: InstalledFontFace)}
  {@const sample = installedFontSample(face)}
  <button type="button" class="installed-font-face" aria-pressed={face === selected} disabled={usingFont} onclick={() => select(face)}>
    <span data-i18n-skip>{face.fullName}</span>
    <span aria-hidden="true" style:font-family={sample.family} style:font-style={sample.style} style:font-weight={sample.weight}>Aa 123</span>
  </button>
{/snippet}

{#if showSources}
  <button type="button" class="font-add" aria-haspopup={supported ? "dialog" : undefined} disabled={importing} onclick={openPicker}>
    <Plus size={14} aria-hidden="true" />{importing ? t("labels.importingFont") : t("labels.addFont")}
  </button>
{:else if supported}
  <button type="button" class="ldt-button ldt-button--sm" aria-haspopup="dialog" onclick={openPicker}>{t("labels.fontsFromComputer")}</button>
{/if}
{#if supported}
  <dialog bind:this={dialog} class="ldt-dialog installed-font-dialog" class:installed-font-dialog--source={choosingSource} aria-labelledby={`${id}-title`} onclose={() => { request++; }} onkeydown={(event) => event.stopPropagation()} oncancel={(event) => { if (usingFont) event.preventDefault(); }}>
    <header class="ldt-dialog__header">
      <h2 id={`${id}-title`} class="ldt-dialog__title">{t(choosingSource ? "labels.addFont" : "labels.fontsFromComputer")}</h2>
      <IconButton label={t("place.closeDialog")} disabled={usingFont} onclick={() => dialog?.close()}><X size={18} /></IconButton>
    </header>
    {#if choosingSource}
      <div class="ldt-dialog__body installed-font-sources">
        <Button onclick={chooseFile}>{t("labels.importFont")}</Button>
        <Button onclick={() => void readFonts()}>{t("labels.fontsFromComputer")}</Button>
      </div>
    {:else}
    <div class="ldt-dialog__body installed-font-body" aria-busy={reading || usingFont}>
      {#if reading}
        <p role="status">{t("labels.readingInstalledFonts")}</p>
      {:else if accessError}
        <p role="alert">{t("labels.fontAccessFailed")}</p>
      {:else}
        <label class="installed-font-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" bind:this={search} bind:value={query} aria-label={t("labels.searchFonts")} placeholder={t("labels.searchFonts")} disabled={usingFont} />
        </label>
        {#if !groups.length}
          <p role="status">{t("labels.noInstalledFontResults")}</p>
        {:else}
          <div class="installed-font-families">
            {#each groups as group (group.family)}
              {#if group.faces.length === 1}
                {@render faceRow(group.faces[0]!)}
              {:else}
                <details open={Boolean(query.trim())}>
                  <summary data-i18n-skip>{group.family}</summary>
                  {#each group.faces as face (face.postscriptName)}{@render faceRow(face)}{/each}
                </details>
              {/if}
            {/each}
          </div>
        {/if}
      {/if}
    </div>
    <footer class="installed-font-actions">
      {#if selected}
        {@const sample = installedFontSample(selected)}
        <span class="installed-font-selection" style:font-family={sample.family} style:font-style={sample.style} style:font-weight={sample.weight} data-i18n-skip>{selected.fullName}</span>
      {/if}
      {#if importError}<small role="alert">{importError}</small>{/if}
      <Button disabled={usingFont} onclick={chooseFile}>{t("labels.importFont")}</Button>
      <Button variant="primary" disabled={!selected || usingFont} onclick={() => void useSelected()}>{usingFont ? t("labels.importingFont") : t("labels.useFont")}</Button>
    </footer>
    {/if}
  </dialog>
{/if}

<style>
  .font-add {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 32px;
    padding: 3px 0 3px 4px;
    border: 0;
    background: transparent;
    color: var(--loidolt-text-accent);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: color-mix(in srgb, var(--loidolt-accent) 16%, transparent);
  }
  @media (pointer: coarse) {
    .font-add { min-height: 40px; }
  }
  .font-add:hover { text-decoration: underline; }
  .font-add:focus-visible { outline: 2px solid var(--loidolt-accent); outline-offset: 2px; }
  .font-add:disabled { opacity: 0.65; cursor: default; }
  .installed-font-dialog {
    position: fixed;
    inset: 16px;
    margin: auto;
    transform: none;
    width: min(480px, calc(100% - 32px));
    height: min(560px, calc(100dvh - 32px));
    max-width: none;
    max-height: calc(100dvh - 32px);
    padding: 0;
    overflow: auto;
    font-weight: 400;
  }
  .installed-font-dialog--source { height: fit-content; }
  .installed-font-sources { display: flex; flex-wrap: wrap; gap: 8px; }
  .installed-font-dialog:not([open]) { display: none; }
  .installed-font-dialog[open] {
    display: flex;
    flex-direction: column;
  }
  .installed-font-body { display: flex; flex: 1; flex-direction: column; min-height: 0; }
  .installed-font-body p { margin: 0; }
  .installed-font-search {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border: 1px solid var(--loidolt-border);
    margin-bottom: 8px;
    flex: none;
  }
  .installed-font-search input {
    flex: 1;
    min-width: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    border: 0;
  }
  .installed-font-families { display: grid; align-content: start; gap: 4px; min-height: 0; overflow-y: auto; }
  .installed-font-families summary { cursor: pointer; padding: 8px; }
  .installed-font-families details .installed-font-face { padding-inline-start: 24px; }
  .installed-font-face {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    width: 100%;
    padding: 8px;
    border: 1px solid transparent;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .installed-font-face:hover, .installed-font-face[aria-pressed="true"] {
    border-color: var(--loidolt-border);
    background: var(--loidolt-surface);
  }
  .installed-font-face span:last-child { flex: none; font-size: 1.375rem; }
  .installed-font-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    padding: 12px 24px 16px;
    border-top: 1px solid var(--loidolt-border);
  }
  .installed-font-selection, .installed-font-actions small { flex-basis: 100%; }
  .installed-font-selection { font-size: 1.375rem; overflow-wrap: anywhere; }
</style>
