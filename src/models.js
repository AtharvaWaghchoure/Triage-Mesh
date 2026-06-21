import {
  LLAMA_3_2_1B_INST_Q4_0,
  SMOLLM2_360M_INST_Q8,
  QWEN3_1_7B_INST_Q4,
  GTE_LARGE_FP16,
  EMBEDDINGGEMMA_300M_Q4_0,
  PARAKEET_SORTFORMER_4SPK_V2_1_Q8_0,
  PARAKEET_TDT_0_6B_V3_Q8_0,
  OCR_LATIN_RECOGNIZER_1,
  BERGAMOT,
  TTS_EN_SUPERTONIC_Q8_0,
  MEDGEMMA_4B_IT_Q8_0,
} from "@qvac/sdk";
import { resolve } from "node:path";

export const MODELS = {
  tiny: SMOLLM2_360M_INST_Q8,
  small: LLAMA_3_2_1B_INST_Q4_0,
  fallback: QWEN3_1_7B_INST_Q4,
  embeddings: GTE_LARGE_FP16,
  embeddingsSmall: EMBEDDINGGEMMA_300M_Q4_0,
  sttDiarize: PARAKEET_SORTFORMER_4SPK_V2_1_Q8_0,
  sttTranscribe: PARAKEET_TDT_0_6B_V3_Q8_0,
  ocr: OCR_LATIN_RECOGNIZER_1,
  translate: BERGAMOT,
  tts: TTS_EN_SUPERTONIC_Q8_0,
  medgemma: MEDGEMMA_4B_IT_Q8_0,
};

// A local GGUF path (QVAC_MEDPSY_SRC) needs an explicit engine and an absolute path; the SDK model
// constants already carry both. Spread into a reasoning-model loadModel() options object.
export function llmModelType(modelSrc) {
  return typeof modelSrc === "string"
    ? { modelSrc: resolve(modelSrc), modelType: "llamacpp-completion" }
    : {};
}

export function resolveMedPsy({ size = "4B" } = {}) {
  if (process.env.QVAC_MEDPSY_SRC) return process.env.QVAC_MEDPSY_SRC;
  console.warn(
    `[models] QVAC_MEDPSY_SRC not set, MedPsy-${size} is not in the registry.\n` +
    `         Download qvac/MedPsy-${size}-GGUF (Q4_K_M) from HuggingFace, set QVAC_MEDPSY_SRC=<path>.\n` +
    `         Falling back to MedGemma-4B (the registry medical baseline MedPsy beats).`
  );
  return MODELS.medgemma;
}
