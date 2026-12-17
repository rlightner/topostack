<script lang="ts">
  import { fontEntry, isLocalFont, projectFonts, type LocalFontId, type ProjectConfigV1 } from "@topostack/core";
  import InstalledFontPicker from "./panels/InstalledFontPicker.svelte";
  import { t } from "$lib/i18n/i18n.svelte";

  let { project, onRestore }: { project: ProjectConfigV1; onRestore: () => void } = $props();
  const required = $derived(projectFonts(project).filter(isLocalFont));
  let available = $state<LocalFontId[]>();
  let input = $state<HTMLInputElement>();
  let busy = $state(false);
  let problem = $state("");
  const missing = $derived(available ? required.filter((id) => !available!.includes(id)) : []);

  $effect(() => {
    if (!required.length) return;
    let mounted = true;
    let stop: (() => void) | undefined;
    void import("$lib/domain/local-fonts").then(({ watchLocalFonts }) => {
      if (mounted) stop = watchLocalFonts((ids) => { available = ids; });
    });
    return () => { mounted = false; stop?.(); };
  });

  function useRestoredFont(id: LocalFontId) {
    available = [...new Set([...available ?? [], id])];
    problem = "";
    if (!missing.length) onRestore();
  }

  async function restore(file: File | undefined) {
    if (!file) return;
    busy = true;
    problem = "";
    try {
      const { importLocalFont } = await import("$lib/domain/local-fonts");
      const id = await importLocalFont(file, missing);
      useRestoredFont(id);
    } catch (error) {
      problem = error instanceof Error ? error.message : t("labels.importFontFailed");
    } finally {
      busy = false;
      if (input) input.value = "";
    }
  }
</script>

{#if missing.length}
  <div class="detail-group">
    <p class="subgroup-heading">{t("labels.missingFonts")}</p>
    {#each missing as id (id)}<p>{t("labels.restoreFontHint", { font: fontEntry(id).name })}</p>{/each}
    <input type="file" hidden bind:this={input} accept=".ttf,.otf" onchange={(event) => void restore(event.currentTarget.files?.[0])} />
    <button type="button" class="placement-start" disabled={busy} onclick={() => input?.click()}>{t("labels.restoreFont")}</button>
    <InstalledFontPicker onUse={useRestoredFont} onChooseFile={() => input?.click()} expected={missing} />
    {#if problem}<small role="status">{problem}</small>{/if}
  </div>
{/if}
