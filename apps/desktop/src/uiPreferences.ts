// UI preference normalisation and theme resolution over saved settings.
import type {
  JsonObject,
  UiPreferences,
  UtilityPanelTab,
} from "./types";
import { defaultUiPreferences, normalizeFloorRailWidth } from "./ParitySurfaces";
import { builtInThemes, validateTheme } from "./theme";

export function preferencesFromSettings(settings: JsonObject): UiPreferences {
  const stored = settings.desktopUiPreferences;
  const source = stored && typeof stored === "object" ? stored as Partial<UiPreferences> : {};
  const supportedSource = Object.fromEntries(
    Object.entries(source).filter(([key]) => key !== "paneHeaderHeight" && key !== "showSuggestions"),
  ) as Partial<UiPreferences>;
  const expandedProjectIds = Array.isArray(source.expandedProjectIds)
    ? [...new Set(source.expandedProjectIds.filter((id): id is string => typeof id === "string").slice(0, 128))]
    : [];
  const lastCanvasByProject = source.lastCanvasByProject && typeof source.lastCanvasByProject === "object" && !Array.isArray(source.lastCanvasByProject)
    ? Object.fromEntries(Object.entries(source.lastCanvasByProject).filter((entry): entry is [string, string] => typeof entry[1] === "string").slice(0, 128))
    : {};
  const floorRailWidthByProject = source.floorRailWidthByProject && typeof source.floorRailWidthByProject === "object" && !Array.isArray(source.floorRailWidthByProject)
    ? Object.fromEntries(Object.entries(source.floorRailWidthByProject)
      .filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]))
      .slice(0, 128)
      .map(([projectId, width]) => [projectId, normalizeFloorRailWidth(width)]))
    : {};
  const customThemes = Array.isArray(source.customThemes) ? source.customThemes.flatMap((theme) => {
    try {
      return [validateTheme(theme)];
    } catch {
      return [];
    }
  }) : [];
  return {
    ...defaultUiPreferences,
    ...supportedSource,
    appearanceMode: source.appearanceMode === "system" ? "system" : "fixed",
    fixedThemeId: typeof source.fixedThemeId === "string"
      ? source.fixedThemeId
      : source.theme === "paper" || settings.theme === "mono-light" ? "mono-light" : "mono-dark",
    systemLightThemeId: typeof source.systemLightThemeId === "string" ? source.systemLightThemeId : "mono-light",
    systemDarkThemeId: typeof source.systemDarkThemeId === "string" ? source.systemDarkThemeId : "mono-dark",
    customThemes,
    showStickerLensBackground: source.showStickerLensBackground !== false,
    headingFontFamily: typeof source.headingFontFamily === "string" ? source.headingFontFamily : defaultUiPreferences.headingFontFamily,
    sidebarCollapsed: source.sidebarCollapsed === true,
    expandedProjectIds,
    lastCanvasByProject,
    floorRailWidthByProject,
    utilityPanelWidth: Math.min(560, Math.max(320, typeof source.utilityPanelWidth === "number" ? source.utilityPanelWidth : 400)),
    utilityPanelTab: source.utilityPanelTab === "git" || source.utilityPanelTab === "history" ? source.utilityPanelTab : "inbox",
    theme: source.theme === "paper" || settings.theme === "mono-light" ? "paper" : "graphite",
    uiFontFamily: typeof source.uiFontFamily === "string"
      ? source.uiFontFamily === "Inter" ? "Inter Variable" : source.uiFontFamily
      : normalizeUiFont(typeof settings.appFontFamily === "string" ? settings.appFontFamily : defaultUiPreferences.uiFontFamily),
    codeFontFamily: typeof source.codeFontFamily === "string"
      ? source.codeFontFamily
      : typeof settings.monoFontFamily === "string" ? settings.monoFontFamily : defaultUiPreferences.codeFontFamily,
    uiScale: normalizeUiScale(source.uiScale),
  };
}

export function utilityPanelSelection(open: boolean, tab: UtilityPanelTab, requested: UtilityPanelTab) {
  return { open: tab === requested ? !open : true, tab: requested };
}

export function normalizeUiFont(value: string): string {
  return ["Segoe UI Variable Text", "Inter"].includes(value) ? defaultUiPreferences.uiFontFamily : value;
}

export function normalizeUiScale(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(2, Math.max(.5, Math.round(value * 10) / 10))
    : 1;
}

export function normalizeLegacyWindowsPreferences(settings: JsonObject): JsonObject | undefined {
  if (settings.version !== 1) return undefined;
  const fixedThemeId = typeof settings.fixedThemeId === "string" ? settings.fixedThemeId : "mono-dark";
  const customThemes = Array.isArray(settings.customThemes) ? settings.customThemes : [];
  const activeTheme = [...builtInThemes, ...customThemes]
    .find((theme) => theme && typeof theme === "object" && "id" in theme && theme.id === fixedThemeId);
  return {
    theme: activeTheme && "variant" in activeTheme && activeTheme.variant === "light" ? "paper" : "graphite",
    appearanceMode: settings.mode === "system" ? "system" : "fixed",
    fixedThemeId,
    systemLightThemeId: settings.systemLightThemeId,
    systemDarkThemeId: settings.systemDarkThemeId,
    customThemes,
    uiFontFamily: settings.uiFontFamily,
    codeFontFamily: settings.codeFontFamily,
    uiFontSize: settings.uiFontSize,
    terminalFontSize: settings.terminalFontSize,
    sidebarWidth: settings.sidebarExpandedWidth,
    showPaneActions: settings.showPaneActions,
    showProjectPaths: settings.showProjectPaths,
    showRecentActivity: settings.showRecentActivity,
    showAgentRail: settings.showAgentRail,
  };
}

export function resolvedTheme(preferences: UiPreferences, systemUsesLight: boolean) {
  const themes = [...builtInThemes, ...preferences.customThemes];
  const id = preferences.appearanceMode === "system"
    ? systemUsesLight ? preferences.systemLightThemeId : preferences.systemDarkThemeId
    : preferences.fixedThemeId;
  const requiredVariant = preferences.appearanceMode === "system" ? systemUsesLight ? "light" : "dark" : undefined;
  return themes.find((theme) => theme.id === id && (!requiredVariant || theme.variant === requiredVariant))
    ?? builtInThemes.find((theme) => theme.id === (requiredVariant === "light" ? "mono-light" : "mono-dark"))!;
}
