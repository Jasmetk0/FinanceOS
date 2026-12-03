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

## Conversational workspace prototype

The Analyst page now contains an independent session-only chat workspace. Up to six in-memory threads and twelve completed turns per thread. New questions read fresh existing three-summary evidence; the user selects the scope and explicitly previews and approves each model request. The last two completed same-topic turns can optionally be attached, default off, as bounded unverified context. Only question and model summary are attached, not earlier raw report data; historical summaries may themselves contain personal information or incorrect claims. The server validates shape and exact consent, not authenticity of user-provided conversation excerpts. Model text is untrusted; no tools, raw SQL, automatic memory, persistent storage, cloud fallback or autonomous actions. Switching/deleting threads or editing the draft discards the prepared request; abort does not retract already delivered data. Reload/navigation can lose the session. Real model inference and broader evidence catalog remain future work. Browser mock verifies actual two-turn submission, optional history and isolated threads.

## Financial evidence: personal budget

An explicit new chat topic reads only the existing personal cash-flow calculation (up to three available monthly summaries, no label queries). A separate strict report schema contains one deterministic finding with CZK income components, net expenses after refunds, net cash flow and savings rate; no model arithmetic is required. Invalid month sequences, future months, nonfinite or unsafe amounts are withheld; empty evidence is unavailable, not zero. Coverage inherits the existing cash-flow calculation, including known manual and Trading 212 card records only; not all investment income or all bank records. The scope is bound into the exact canonical approval and recomputed at authorization and submission. No historical chat or old scope is automatically broadened. Browser mock verifies synthetic signed card spend/refund/cashback amounts, current scope and actual model payload. Real model inference and financial data acceptance remain open.

## Financial evidence: investment capital and returns

New explicit portfolio topic projects only existing investment performance aggregates (brokerage, crypto and P2P), distinguishes recorded value, deposits, withdrawals, external rewards and net contributed capital. The deterministic estimated gain/loss and simple return are withheld when data are partial or positive accounts lack recorded external flows; missing evidence is never zero. No account names, instruments, raw rows or labels are included. No XIRR yet: its time-dependent valuation endpoint needs a separate stable as-of contract for exact reauthorization. Values are displayed to cents, simple return to two decimal places. Not a monthly result, tax basis or independently reconciled history. The exact payload is recomputed at both authorization and use. Synthetic unit and browser/mock coverage, not genuine inference or private account validation.
