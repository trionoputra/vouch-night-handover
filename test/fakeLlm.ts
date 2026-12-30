import type { Llm, ProseExtraction, Synthesis, SynthesisInput } from "../src/llm.js";
import { GenerationError } from "../src/llm.js";

export class FakeLlm implements Llm {
  readonly model = "fake";
  lastSynthesisInput: SynthesisInput | null = null;
  calls = 0;
  constructor(
    private extraction: ProseExtraction = { entries: [] },
    private synthesis: (input: SynthesisInput) => Synthesis = () => ({ items: [] }),
    private fail = false,
  ) {}
  async extractProse(): Promise<ProseExtraction> {
    this.calls++;
    if (this.fail) throw new GenerationError("boom", "extract_prose");
    return this.extraction;
  }
  async synthesize(input: SynthesisInput): Promise<Synthesis> {
    this.calls++;
    if (this.fail) throw new GenerationError("boom", "synthesize");
    this.lastSynthesisInput = input;
    return this.synthesis(input);
  }
}
