# rea-nano

[![nanolized by nanolize](https://img.shields.io/badge/nanolized_by-nanolize-76B900?style=flat&labelColor=050607)](https://nanolize.github.io/nanolize-project-page/)
[![Upstream](https://img.shields.io/badge/upstream-morluto%2Frea%40427c6601-050607?style=flat&labelColor=16181B)](https://github.com/morluto/rea/tree/427c66018e54012ab4d9705bdfaa3317ade48b74)
[![Source Tokens](https://img.shields.io/badge/source_tokens-%E2%88%9299.2%25-76B900?style=flat&labelColor=050607)](#2-size--scope-breakdown)
[![Behavior Checks](https://img.shields.io/badge/behavior_checks-8%2F8_pass-76B900?style=flat&labelColor=050607)](#3-verification--benchmarks)
[![License](https://img.shields.io/badge/license-MIT-4C7614?style=flat&labelColor=050607)](LICENSE)
[![Verification Demo](https://img.shields.io/badge/demo-verification_report-76B900?style=flat&labelColor=050607)](https://nanolize.github.io/nanolize-project-page/results/rea/)

A [*nanolize*](https://nanolize.github.io/nanolize-project-page/) rewrite of [`morluto/rea`](https://github.com/morluto/rea/tree/427c66018e54012ab4d9705bdfaa3317ade48b74) at commit `427c6601` — **99.2% fewer source tokens** excluding files kept verbatim (`7,850,504 → 66,133` tokens; **−23.7%** within the `72` rewritten `src/domain/` and `src/kernel/` modules alone), preserving `102` supporting source modules verbatim and passing all **8 / 8 frozen behavior check groups**.

> The original upstream README is preserved in [`README.md`](README.md). To inspect the exact rewrite diff against the upstream snapshot, run `git diff 1b632ed3 7536f1df` (the upstream snapshot and the rewrite, the first two commits of this repository).

---

## 1. Nanolization Summary

| Field | Value |
|---|---|
| **Upstream Repository** | [`morluto/rea`](https://github.com/morluto/rea) |
| **Base Commit** | [`427c66018e54012ab4d9705bdfaa3317ade48b74`](https://github.com/morluto/rea/tree/427c66018e54012ab4d9705bdfaa3317ade48b74) (`427c6601`) |
| **License** | MIT License ([`LICENSE`](LICENSE)) |
| **Domain / Language** | Reverse engineering (binary container & domain core) · TypeScript (Node.js) |
| **Scope** | `Selected` — core domain & kernel layers rewritten (`src/domain/`, `src/kernel/`); supporting runtime modules carried verbatim; unselected application, CLI, MCP server, and tool-integration layers dropped |
| **Source Size (excl. kept verbatim)** | `7,850,504 → 66,133` tokens (**−99.2%**, 0.84% retained; combines core rewrite and feature selection; excluding tests) |
| **Rewritten Modules** | `72` TypeScript source files (`64` in `src/domain/`, `8` in `src/kernel/`) · `86,667 → 66,133` tokens (**−23.7%**) · `10,416 → 8,141` lines (**−21.8%**) |
| **Kept Verbatim (Source)** | `102` non-test source files (`22,564` lines · `181,935` tokens, byte-identical to upstream) |
| **Unselected Subsystems Dropped** | `3,855` non-test source files (`971,136` lines · `7,763,837` tokens) |
| **Behavior Checks** | **8 / 8 passed** (frozen behavior check groups verified on original before rewrite) |
| **Run Cost & Wall Time** | `$214.67` · `6h 3min` |
| **Interactive Demo** | [nanolize.github.io/nanolize-project-page/results/rea/](https://nanolize.github.io/nanolize-project-page/results/rea/) |

---

## 2. Size & Scope Breakdown

Measured across non-test source files using *nanolize*'s `cl100k_base` source-token policy (excluding tests, verifier configs, documentation, and binary assets, and excluding files kept verbatim from both numerator and denominator):

| Category | Files (Orig → Nano) | Lines (Orig → Nano) | Tokens (Orig → Nano) | Token Change |
|---|---:|---:|---:|---:|
| **Rewritten core (`src/domain/`)** | 64 → 64 | 10,259 → 8,018 | 85,354 → 65,162 | **−23.7%** |
| **Rewritten core (`src/kernel/`)** | 8 → 8 | 157 → 123 | 1,313 → 971 | **−26.0%** |
| **Rewritten core subtotal** | **72 → 72** | **10,416 → 8,141** | **86,667 → 66,133** | **−23.7%** |
| **Unselected subsystems dropped** | 3,855 → 0 | 971,136 → 0 | 7,763,837 → 0 | −100.0% |
| **Source excl. kept verbatim** *(headline metric)* | **3,927 → 72** | **981,552 → 8,141** | **7,850,504 → 66,133** | **−99.2%** |
| **Kept verbatim** *(unchanged bytes)* | 102 → 102 | 22,564 → 22,564 | 181,935 → 181,935 | 0.0% |

### Rewritten Scope Highlights (`72` files)

- **Executable & binary format parsers (`src/domain/`)**: `binaryContainer.ts` (`901 → 799`), `rawBinary.ts` (`636 → 517`), `binaryTargetTypes.ts` (`498 → 386`), `peOptionalHeader.ts` (`245 → 149`), `gamecubeDol.ts` (`229 → 166`), `zipEndOfCentralDirectory.ts` (`200 → 56`), `zipPackageFormat.ts` (`163 → 90`), `elfFixedHeader.ts` (`150 → 126`), `elfProgramHeader.ts` (`93 → 46`), `elfRawTableDeclarations.ts`, `architectureVariant.ts`, `apple/bundleResourceRoot.ts`, and `targetFormats.ts`.
- **Evidence, digests, budgets & validation (`src/domain/`)**: `evidence.ts` (`918 → 834`), `targetFailure.ts` (`412 → 320`), `jsonValue.ts` (`370 → 298`), `targetIdentity.ts` (`366 → 261`), `browserObservation.ts` (`365 → 256`), `analysisResourceLimits.ts` (`353 → 165`), `immutableJson.ts` (`320 → 278`), `offsetDateTime.ts` (`233 → 200`), `directoryTreeDigest.ts` (`219 → 159`), `browserDeadline.ts` (`214 → 148`), `schemaConstraints.ts` (`211 → 187`), `parseFailure.ts` (`209 → 172`), `canonicalJsonDigestSteps.ts`, `canonicalDigest.ts`, `recordedTransportUrl.ts`, `virtualFileMapping.ts`, and supporting domain value modules.
- **Low-level kernel utilities (`src/kernel/`)**: `FifoQueue.ts`, `byteToHex.ts`, `errorMessage.ts`, `isRecord.ts`, `nodeCodecResult.ts`, `reportedSystemCode.ts`, `sha256Hex.ts`, and `trimEdges.ts`.

**What was kept verbatim (`102` non-test source files, `22,564` lines, `181,935` tokens):**
- `64` remaining supporting domain modules under `src/domain/` (e.g., error taxonomy, `peCoffHeader.ts`, `peMachine.ts`, canonical ordering, fixtures).
- `18` process management helpers (`src/process/`), `7` filesystem helpers (`src/filesystem/`), `3` config helpers (`src/config/`), `2` Windows helpers (`src/windows/`), `src/platform/HostPlatform.ts`, `src/generatedPackageMetadata.ts`, and `6` build/verification helper scripts (`scripts/lib/*`, `scripts/generate-package-metadata.mjs`).
- Upstream test suites (`tests/`, `3,214` files, co-located `*.test.ts` files across `src/`, and `bridge/` Python test scripts), verifier config (`vitest.config.ts`), and `.gitmodules` submodule pins (`third_party/*`) are retained for traceability and test execution.

---

## 3. Verification & Benchmarks

### 3.1 Run Verification Summary

| Verification Track | Result | Notes |
|---|---|---|
| **Frozen behavior checks** | **8 / 8 pass** | Frozen on upstream `morluto/rea@427c6601` before rewriting; all 8 check groups pass on the delivered nano repository |
| **Source token reduction** | **−99.2%** | Source tokens excluding kept-verbatim files (`7,850,504 → 66,133`; `−23.7%` within the `72` rewritten modules; `−96.9%` if kept-verbatim files are counted on both sides) |
| **Run cost & wall time** | `$214.67` · `6h 3min` | End-to-end *nanolize* rewrite run |

### 3.2 Project-Page Demo

The interactive report at [nanolize.github.io/nanolize-project-page/results/rea/](https://nanolize.github.io/nanolize-project-page/results/rea/) reports the headline `−99.2%` / `8 / 8` metrics for this rewrite alongside measurements made after delivery on the code of this repository against base commit `427c6601`: the `16` header-reading functions both trees have (ELF fixed header and program headers, DOS MZ, PE COFF record and optional header) give the same answers for `26 / 26` released executables (ELF across x86_64/arm64/arm/x86/MIPS/PowerPC/RISC-V/s390x, PE, and DOS MZ; the 3 Mach-O and universal binaries are refused the same way by both, since no function here reads Mach-O) and for `26 / 26` damaged inputs; an in-browser comparison runs those functions on each tree's own modules; and the `70` test files of `src/domain/` and `src/kernel/` that start in this repository give the original's result on all `961` cases.

---

## 4. Verification Scope & Known Gaps

*nanolize* reports verification outcomes and boundaries explicitly rather than claiming complete equivalence:

- **Feature-selected scope**: This repository targets `rea`'s selected core domain and kernel layers (`src/domain/`, `src/kernel/`). Unselected application workflows, CLI entrypoints (`src/cli/`), MCP server layers (`src/server/`, `src/composition/`), deep-analysis tool adapters (`src/ghidra/`, `src/native/`, `src/browser/`, `src/artifacts/`, `src/application/`), documentation (`docs/`), and agent plugin manifests were intentionally omitted.
- **Test suite coverage**: Full repository test commands (`npm test` / `npm run check`) reference omitted CLI, MCP, and provider modules and will not succeed wholesale; run targeted Vitest commands against the retained `src/domain/` and `src/kernel/` suites instead.
- **Line-ending normalization on 3 Windows test stubs**: `tests/fixtures/captureGhidraLaunch.cmd`, `tests/fixtures/pcap/capinfos-stub.cmd`, and `tests/fixtures/pcap/tshark-stub.cmd` differ from upstream only in CRLF → LF line endings (`0` content changes).
- **Submodules**: Upstream `.gitmodules` and the 5 pinned `third_party/*` submodule gitlinks (`binwalk`, `ghidra-nativeaot`, `jadx-headless-mcp`, `unblob`, `wakaru`) are preserved in git metadata without vendoring their trees.
- **Verification boundaries**: Passing the 8 frozen behavior check groups verifies checked domain/kernel behaviors and does not establish full end-to-end equivalence for omitted CLI, MCP, or external-disassembler features.

---

## 5. Quick Start

### Installation

Requires Node.js 22+ and npm (matching `package-lock.json`).

```bash
git clone https://github.com/nanolize/rea-nano.git
cd rea-nano
npm ci
```

### Basic Usage

Core binary-format and domain primitives can be imported directly in TypeScript / Node via Vitest or `tsx`:

```ts
import { readFileSync } from "node:fs";
import { readElfFixedHeader } from "./src/domain/elfFixedHeader.js";

const bytes = readFileSync("/path/to/elf-binary");
const result = readElfFixedHeader(bytes);
console.log(result);
```

### Running Tests

```bash
# Run core executable-header & binary-target tests
npx vitest run src/domain/binaryTarget.test.ts   src/domain/binaryTarget.mips.test.ts   src/domain/binaryTarget.powerpc.test.ts   src/domain/binaryTarget.riscv.test.ts

# Run ELF, PE, GameCube DOL, ZIP, and kernel unit tests
npx vitest run src/domain/elfFixedHeader.test.ts   src/domain/peOptionalHeader.test.ts   src/domain/gamecubeDol.test.ts   src/domain/zipPackageFormat.test.ts   src/kernel/
```

---

## 6. Repository Layout & Differences from Upstream

### Layout

- `src/domain/` — Core binary container parsers (ELF, PE, DOS MZ, Mach-O, universal, DOL, ZIP), evidence models, digests, budgets, and validation (`64` rewritten + `64` kept-verbatim `.ts` modules, plus co-located `*.test.ts` suites)
- `src/kernel/` — Low-level kernel primitives (`8` rewritten `.ts` modules + `7` unit test suites)
- `src/process/`, `src/filesystem/`, `src/config/`, `src/windows/`, `src/platform/` — Verbatim runtime support modules (`31` `.ts` files)
- `tests/` & `scripts/` — Preserved test suites, fixtures, and Vitest support scripts (`vitest.config.ts`)
- `third_party/` & `.gitmodules` — Preserved upstream submodule gitlink references
- `package.json`, `package-lock.json`, `tsconfig*.json` — Preserved Node.js/TypeScript configuration

### Key Differences from Upstream (`427c6601`)

- **Core domain & kernel rewritten (`72` files)**: `src/domain/` (`64` files) and `src/kernel/` (`8` files) were rewritten from `10,416 → 8,141` lines (**−21.8%**).
- **Unselected capabilities removed (`4,568` files total across code, scripts, docs, and configs)**: Non-core `src/cli/`, `src/composition/`, `src/application/` implementation files, `src/server/`, `src/ports/`, `src/contracts/`, `src/ghidra/`, `src/native/`, `src/browser/`, `docs/`, `website/`, `.github/`, and agent plugin bundles were dropped.
- **Preserved documentation**: Upstream [`README.md`](README.md) is kept at the repository root with a top notice linking here (and links to removed docs/assets pointed at commit `427c6601`), and [`LICENSE`](LICENSE) is preserved verbatim.
- **Inspecting exact changes**: Commit 1 (`1b632ed3`) is the unmodified upstream snapshot at `427c6601`; Commit 2 (`7536f1df`) applies the nanolized rewrite and documentation. Later commits change this document only.

---

## 7. About *nanolize*, License & Citation

[*nanolize*](https://nanolize.github.io/nanolize-project-page/) rewrites a repository from scratch into a nano one — cutting code tokens while preserving selected behaviors under frozen verification.

- **Project Page**: [nanolize.github.io/nanolize-project-page/](https://nanolize.github.io/nanolize-project-page/)
- **Documentation**: [ggeeyyi.github.io/nanolize-docs/](https://ggeeyyi.github.io/nanolize-docs/)
- **Organization**: [github.com/nanolize](https://github.com/nanolize)

### License & Attribution

This repository is a derivative work of [REA (`morluto/rea`)](https://github.com/morluto/rea) and remains licensed under the **MIT License** (see [`LICENSE`](LICENSE)). All original copyrights belong to `morluto` and the REA contributors.

### Citation

If you use this codebase, please acknowledge the original **REA** repository (and optionally cite ***nanolize***):

```bibtex
@software{rea2026,
  title  = {REA: Reverse Engineer Anything},
  author = {morluto},
  url    = {https://github.com/morluto/rea},
  year   = {2026}
}

@techreport{nanolize2026,
  title  = {nanolize Code with Agents},
  author = {{nanolize Contributors}},
  year   = {2026}
}
```
