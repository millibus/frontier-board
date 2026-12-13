# Frontier Board — Non-AA freshness closeout (13 Dec 2026 UTC)

Snapshot: `ASOF = "13 Dec 2026"`, `PLAN_ASOF = "13 Dec 2026"` (prepended inside the `13 Dec 2026` UTC changelog block after the Artificial Analysis v5.0.2 migration in PR #39 / `be5de40`).

## Audited scope and verified deltas

### 1. ARC Prize (`https://arcprize.org/leaderboard`, retrieved 13 Dec 2026 UTC)
- **`Gemini 4 Neon`** (`google-gemini-4-neon-low`, standard verified CoT harness, released `2026-11-18`): added `arc1: 98.5`, `arc2: 93.8` (`93.75%`), `arc2cost: 0.32` (`$0.3222`). Low effort ties Medium (`98.5% / 93.75% / $0.5945`) and XHigh (`98.5% / 93.75% / $2.691`), matching the board's cheapest-tie convention (High is `96.5% / 93.33% / $1.1184`). No ARC-AGI-3 run exists.
- **`GPT-5.6 Terra`** (`openai-gpt-5-6-terra-max`): revised `arc2` `83.9 → 82.5%` and `arc2cost` `$1.09 → $1.07` (`$1.0681`). ARC Prize revised the incomplete 118/120 run to the full 120-task denominator (2 missing tasks receive 0 credit; complete-run spend unverified).
- **`GPT-5.6 Luna`**: primary `2026-07-30` checkpoint remains `59.6%` / `$0.18`; updated the `arc2` reference note for the `9 Jul` release from `59.5%` to `58.1%` (`58.06%`).
- **`Gemini 3.1 Pro`** (`gemini-3-1-pro-preview`): revised `arc2cost` `$0.96 → $0.94` (`$0.9382`).
- **`Llama 4 Maverick`** (`Llama-4-Maverick-17B-128E-Instruct-FP8-together`): revised `arc1` `4.4 → 4.3%` (`4.33%`).
- **Excluded non-comparable entries:** `fields-model-2026` (Custom Kaggle Private dataset) and `tufa-labs-2026` (Custom).

### 2. OpenRouter τ²-bench Airline (`2026-12-13.json` export, retrieved `2026-12-13T01:45:12Z`; newest aggregated run `2026-11-20T18:40:53Z`)
- `BENCH.tau2air.asof` bumped from `1 Dec 2026` to `13 Dec 2026 · export snapshot UTC; newest aggregated run 20 Nov 2026`.
- Preserved exact `model_permaslug` identity and existing provider-attribution rule (`auto-routing` when present; otherwise OpenRouter's published representative median provider on the leaderboard page — never averaging displayed providers):
  - **26 eligible existing score changes** as early-Sep runs aged out of the rolling 90-day window:
    - `Llama 4 Maverick` (`meta-llama/llama-4-maverick-17b-128e-instruct`, single `DigitalOcean` run): `40.7 → 37.3` (`37.33%`)
    - `DeepSeek V4 Flash` (exact `0731` checkpoint `deepseek/deepseek-v4-flash-20260731`, auto-routing, 6 runs): `73.4 → 75.7` (`75.67%`) — distinct from `20260423` (`72.2%`)
    - `DeepSeek V4 Pro` (exact `0813` checkpoint `deepseek/deepseek-v4-pro-20260813`, auto-routing, 7 runs): `77.3 → 77.4` (`77.43%`) — distinct from `20260423` (`77.3%`)
    - `MiMo-V2.5-Pro`: `73.6 → 74.3` (`74.27%`)
    - `Claude Fable 5`: `78.6 → 79.2` (`79.24%`)
    - `Claude Haiku 4.5`: `66.1 → 65.6` (`65.58%`)
    - `Qwen3.8 27B`: `76.7 → 77.2` (`77.17%`)
    - `Inkling Small`: `59.8 → 60.3` (`60.33%`)
    - `Claude Opus 4.8`: `76.6 → 77.1` (`77.14%`)
    - `MiniMax M3`: `74.6 → 75.0` (`74.95%`)
    - `Nemotron 3.5 Lightning`: `65.6 → 66.0` (`66.00%`)
    - `Claude Fable 5.1`: `79.2 → 79.6` (`79.56%`)
    - `Claude Sonnet 5`: `74.2 → 73.9` (`73.92%`)
    - `Gemini 3.1 Pro` (auto-routing, single run / 50 tasks): `77.0 → 76.7` (`76.67%`)
    - `Qwen3.8 2.4T A95B`: `74.6 → 74.3` (`74.29%`)
    - `Kimi K2.7 Code`: `74.2 → 74.5` (`74.48%`)
    - `Claude Opus 4.5`: `75.8 → 76.1` (`76.10%`)
    - `Claude Sonnet 4.5`: `72.7 → 73.0` (`73.05%`)
    - `Claude Opus 5`: `77.8 → 78.0` (`78.00%`)
    - `GLM-5.3-Flash`: `75.8 → 75.6` (`75.62%`)
    - `GLM-5.2`: `70.2 → 70.0` (`70.00%`)
    - `DeepSeek V4.1 Flash`: `75.1 → 74.9` (`74.89%`)
    - `Claude Opus 4.7`: `76.3 → 76.4` (`76.38%`)
    - `Claude Opus 4.6`: `74.3 → 74.4` (`74.38%`)
    - `GLM-5.3` (`z-ai/glm-5.3-20260816`, auto-routing, updated to 7 runs / 350 tasks and `2026-12-13.json`): `76.9 → 77.0` (`76.95%`)
    - `Inkling`: `66.9 → 67.0` (`67.00%`)
  - **`Inkling 2 Small` (`thinkingmachines/inkling-2-small-20261107`) retained at `63.3`**: OpenRouter's leaderboard page publishes `median.accuracy = 0.633333` (`63.3%`, representative median provider) across its 6 providers; averaging middle providers (`63.7%`) is disallowed by `BENCH.tau2air.d`.

### 3. Vals AI Terminal-Bench Science 0.1 (`https://www.vals.ai/benchmarks/terminal-bench-science`, page dated 11 Dec 2026, re-read 13 Dec 2026 UTC)
- Updated two previously missed alias rows:
  - `Qwen3.8 Max` (`Qwen 3.8 Max`): `12.86 → 14.29%`
  - `Gemini 3.1 Pro` (`Gemini 3.1 Pro Preview (02/26)`): `1.43 → 2.86%`
- Checked Vals AI Terminal-Bench 4.0, SWE-bench Verified and GPQA Diamond tables with no further missed board-model aliases.

### 4. Official Hugging Face Arena WebDev (`lmarena-ai/leaderboard-dataset`, `webdev/latest-00000-of-00001.parquet`, publish date `2026-12-10`, `category == "overall"`)
- **10 rating updates**:
  - `Muse Spark 1.2` (`Muse Spark 1.2 (xHigh)`): `1533 → 1534` (`1533.69`, `2,101` votes)
  - `GPT-5.6 Terra` (`GPT-5.6 Terra (xHigh, Codex Harness)`): `1520 → 1521` (`1520.57`, `15,302` votes)
  - `Claude Sonnet 5` (`Claude Sonnet 5 (High)`): `1539 → 1540` (`1540.13`, `16,605` votes)
  - `GPT-5.6 Luna` (`GPT-5.6 Luna (xHigh, Codex Harness)`): `1519 → 1520` (`1519.55`, `12,093` votes)
  - `Gemini 3.1 Pro` (`Gemini 3.1 Pro Preview`): `1446 → 1447` (`1446.80`, `23,753` votes)
  - `MiMo-V2.5-Pro`: `1479 → 1480` (`1479.53`, `21,859` votes)
  - `Hy3`: `1506 → 1507` (`1506.99`, `7,997` votes)
  - `Inkling Small` (`Inkling-Small`): `1407 → 1408` (`1407.53`, `5,177` votes)
  - `Nemotron 3.5 Super VL` (`NVIDIA-Nemotron-3.5-Super-VL-120B-A12B (NVFP4)`): `1399 → 1404` (`1403.96`, `7,821` votes; model prose updated to match)
  - `GPT-5` (`GPT-5 (Medium)`): `1418 → 1417` (`1417.49`, `3,075` votes)
- **11 stale vote/variant/date notes refreshed to `10 Dec 2026`**: `Gemini 3.7 Flash` (`14,430` votes), `Muse Spark 1.1` (`7,766`), `Beam 1.0` (`2,450`, model prose updated), `Kimi K2.7 Code` (`4,854`), `Kimi K2.6` (`9,971`), `Gemma 4 31B` (`16,477`), `Mistral Large 3` (`821`), `Claude Opus 4.8` (`17,861`), `Claude Opus 4.7` (`17,840`, default variant preserved), `Claude Opus 4.6` (`18,970`), `GPT-5.5` (`15,306`).

### 5. Vendor subscription plans (`PLAN_ASOF = "13 Dec 2026"`, `PLAN_READ` updated to `13 Dec 2026` for the five re-read families)
- **GitHub Copilot** (`https://docs.github.com/en/copilot/reference/ai-models/supported-models` & `get-started/plans`, live read `13 Dec 2026`): added `GPT-6.3 Astra` (GA) and `Claude Fable 5` (GA) to Pro+ and Max; added `Claude Haiku 4.5` (GA) to Pro, Pro+ and Max. Kept `Claude Opus 4.8` excluded from monthly plans per Footnote 4 (retired `2026-11-16` for monthly subscribers; annual-only).
- **StepFun Step Plan** (`https://platform.stepfun.ai/step-plan` vs `docs/en/step-plan/overview`, live read `13 Dec 2026`): followed live `platform.stepfun.ai/step-plan` — added in-stock `step-max` (`Max`, `$59/mo`, `$589/yr`, `20,000M` credits/mo), renamed `step-plus` / `step-pro` labels to `Plus` / `Pro`, added FAQ #10 peak-hour `2×` credit billing for `Step 5 Preview` (`Mon–Fri 09:00–12:00` and `14:00–18:00 UTC+8`, excluding China holidays, from `17 Nov 2026`), removed obsolete out-of-stock Flash Mini / Flash Max wording from `step-plus.note` and `CAVEATS[4]`, and documented the conflict with StepFun's older docs overview (`Flash Mini $6.99 / 400M` … `Flash Max $99 / 40,000M`). Kept `STEPS` as `Step 5 Preview` and `Step 3.7 Flash` (`Step 5` GA is not named in Step Plan's supported-models list).
- **Ollama Cloud** (`https://ollama.com/pricing` & `https://ollama.com/library/gemma4`, live read `13 Dec 2026`): added `Gemma 4 31B` (`gemma4:31b-cloud`), `GLM-5.2`, `Kimi K2.6` and `Nemotron 3 Super` to `ollama-pro` and `ollama-max`.
- **Alibaba Model Studio Token Plan** (`https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-overview`, live read `13 Dec 2026`): added `DeepSeek V4 Flash` (`deepseek-v4-flash-0731`) to `tokenplan-lite`, `essential`, `standard` and `pro`.
- **Z.ai GLM Coding Plan** (`https://z.ai/subscribe`, `docs.z.ai/devpack/faq`, `docs.z.ai/devpack/latest-model`, `docs.z.ai/guides/llm/glm-5.4` vs `docs.z.ai/devpack/overview`, live read `13 Dec 2026`): populated published annual prices (`yr`) from `z.ai/subscribe` (`$151.20` Lite, `$672` Pro, `$1,411.20` Max; 30% off yearly); replaced previously unverified GLM-5.4/GLM-5.3-Flash credit-multiplier figures in `PLAN_FAMILIES.glm.burn` with the exact table published on `docs.z.ai/devpack/overview` (`GLM-5.3` `6.9 / 1.7 / 24`, `GLM-5.3-Flash` `2.3 / 0.56 / 8`, off-peak half rate) plus `docs.z.ai/guides/llm/glm-5.4`'s published `1.5×` weekly quota statement, and explicitly documented the vendor-page discrepancy (`devpack/overview` still omits `GLM-5.4`).

## Explicit remaining coverage gaps

- **Arena Text (style control):** official HF snapshot remains `2026-11-22`; no newer official snapshot published.
- **ARC Prize:** no standard-harness runs published yet for `GPT-6.3 Astra`, `MiniMax M4`, `GLM-5.4`, `Muse Ember 1.1`, `Amazon Ergo`, `Ling 3.2 Flash`, `Qwen4 35B A3B`, `Hy4 Flash`, `Step 5`, `ERNIE 5.5 Flash Preview`, or `Ling-3.2-air`; `Gemini 4 Neon` has no ARC-AGI-3 run.
- **OpenRouter τ²-bench Airline:** `2026-12-13` export contains no runs newer than `2026-11-20` and no coverage for any Dec 2026 model launches.
- **Unre-read subscription families:** `claude`, `google`, `xsub`, `kimi`, `mimo`, `vibe` retain `PLAN_BASE_READ = "18 Nov 2026"`, and `chatgpt`, `musecode`, `mplan`, `byteplus` retain `PLAN_READ = "12 Dec 2026"`.
- **Benchmarks with no new official standard-model updates:** Vals AI SWE-bench Verified (frozen after `1 Sep 2026`), Scale SWE-bench Pro (undated), Sierra τ³-Banking (no new standard runs), METR Time Horizons (stopped `8 Sep 2026`), WeirdML v3 (prepared `13 Nov 2026`), OSWorld / OSWorld 2.0, and legacy no-tools HLE.
- **Excluded categories:** restricted cybersecurity editions (`Claude Mythos 5/5.1/5.2`, `GPT-5.6 Cyber`, `GPT-6 Cyber`), custom/private-dataset ARC submissions (`fields-model-2026`, `tufa-labs-2026`), and unverified/vendor-only model candidates remain excluded.
