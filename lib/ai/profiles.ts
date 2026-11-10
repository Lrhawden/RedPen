import { MODELS } from "./models";

export type ModelProfile = "economy" | "premium";
export type MarkingMode = "standard" | "thorough" | "quick";
export type ProfileModels = Record<keyof typeof MODELS, string> & { sceptic: string };

export const PROFILE_MODELS: Record<ModelProfile, ProfileModels> = {
  economy: {
    extract: MODELS.extract,
    readerA: "google/gemini-3.8-flash",
    readerB: "openai/gpt-6-luna",
    markerA: "openai/gpt-6-luna",
    markerB: "google/gemini-3.8-flash",
    sceptic: "google/gemini-3.1-pro-preview",
    referee: "openai/gpt-6-astra",
    feedback: "google/gemini-3.1-flash-lite",
  },
  premium: { ...MODELS, sceptic: MODELS.markerA },
};

export function modelsFor(profile: string | null | undefined): ProfileModels {
  return PROFILE_MODELS[profile === "economy" ? "economy" : "premium"];
}

export function markingModeFor(mode: string | null | undefined): MarkingMode {
  return mode === "quick" || mode === "thorough" ? mode : "standard";
}
