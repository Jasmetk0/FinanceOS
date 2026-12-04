# FinanceOS AI Intelligence — phase 1

Base: frozen non-AI #170 (e3ab0885968a18d2c2ad07e38198ff8d7e1f5e03). This experimental work is isolated from Stable.

## Architecture and roadmap

1. **Scoped natural-language questions:** optional user text over selected deterministic evidence, exact preview and per-request consent. Implemented in this change, pending verification. No arbitrary data lookup or conversation memory.
2. **Evidence catalog:** broaden deterministic, read-only finance facts and clearly marked time windows. Add income, portfolio history, goal and cash-flow topics with explicit coverage. Verify numeric calculations independently.
3. **Conversational workspace:** bounded session history, explicit evidence selection per turn, visible source citations and uncertainty. No hidden persistent memory or background model invocation by default.
4. **Model quality and reports:** evaluate genuine local inference against synthetic scenarios; measure correctness, latency, refusals and hallucinations. User-approved local report downloads, no automatic financial advice or trading.
5. **Operational readiness:** local model setup and compatibility, resource controls, accessibility, privacy review and real user acceptance. No automatic external/cloud fallback.

## Current behavior

Choose a topic after running local analysis. An optional 300-character custom question is added to exactly the selected report evidence. The deterministic answer remains unchanged. The model receives the exact approved JSON plus fixed output-schema instruction, with no new query, tools, credentials or account labels. The server reconstructs the scope from current evidence, verifies exact canonical text and model, and consumes a short-lived single-use grant. A change to the question hides the preview and discards UI approval. The existing model gate is off by default, denies financial use in Preview and limits direct model use to the current three-summary report. No auto submission or storage of custom questions; browser/OS or the configured service may still retain data independently. Do not enter secrets. Use a trustworthy offline local service with cloud disabled; loopback is not proof of offline operation.

The model is an existing local language model via Ollama, not a newly trained FinanceOS foundation model. FinanceOS owns the evidence, consent, validation and interface. Valid source IDs do not prove truthful interpretation. Model output remains untrusted plain text. Tests use an owned loopback mock, not real inference, real accounts or credentials. Actual local model quality and hardware suitability remain open.
