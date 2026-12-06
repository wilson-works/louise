# Could Qwen4 work, and what can the next PC run?

Asked 2026-12-05 by the owner, through Kody: "also look at Qwen4 to see if it could work", and prepping for the next
PC (RTX 5060 Ti 16GB, a second card later, 32 GB memory, 1 TB drive). The full page is `page.html` in this folder.

## Short answer

- Qwen4-35B-A3B is real, Apache 2.0, and reads pictures [^1][^2]. It is about 57B parts in all (35B model, 20B
  word-pattern table, 2B speed-up head), so a 4-bit copy is about 32 GB [^1][^3][^4].
- On paper it runs on 16 GB of card with the table and some experts in 32 GB of memory [^5][^6]. Memory is tight
  (our arithmetic). Measured on a 5060 Ti (added 2026-12-06): one user reports 31 tokens a second on one card with
  vision and 200k context [^12]; one writer reports 91 to 141 on two cards, thinking off, 11 of 11 image cases right
  [^13]. Neither gives main memory size. Older second-hand guesses said 32 to 80 [^7].
- The safe first step for Double Check is Qwen3-VL-8B (5.03 GB at 4-bit, 8.71 GB at 8-bit) [^8].
- Blackwell needs CUDA 12.8 or newer [^9][^10]; llama.cpp b12969 (Dec 3) is the first build with Qwen4 [^11].
- Nothing moves, and the 3060 Ti stays, until the new box passes the 300-page Double Check pack.

How sure: the model facts come from Qwen's own card and file lists, and two pages agree except on active parts (3B on
the card, 3.8B on the Hugging Face blog). Speed rests on one user post (one card) and one blog (two cards): two
leads on our exact card, not our measurement.

Not verified: the CPU's PCIe version (AMD's page did not load), the card's lane count (NVIDIA's page gives none), and
which model Bert's checker uses today.

## Sources (all read 2026-12-05)

- [^1] Qwen model card: https://huggingface.co/Qwen/Qwen4-35B-A3B (and its LICENSE file, Apache 2.0)
- [^2] Hugging Face launch post: https://huggingface.co/blog/qwen4
- [^3] Unsloth files and table notes: https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main , https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main/engram
- [^4] ggml-org files: https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF/tree/main
- [^5] Unsloth table notes (table in main memory): https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main/engram
- [^6] llama.cpp server guide (`--n-cpu-moe`, `--moe-cache-mib`, `--tensor-split`): https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md
- [^7] FreakyJolly, second-hand speeds, dated 2026-12-05: https://freakyjolly.com/qwen4-35b-a3b-16gb-gpu/ ; Tokios guide: https://docs.tokios.com/models/qwen4
- [^8] Qwen3-VL-8B and 32B files: https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/tree/main , https://huggingface.co/Qwen/Qwen3-VL-32B-Instruct-GGUF/tree/main
- [^9] NVIDIA RTX 5060 family specs: https://www.nvidia.com/en-us/geforce/graphics-cards/50-series/rtx-5060-family/
- [^10] CUDA 12.8 release notes: https://docs.nvidia.com/cuda/archive/12.8.0/cuda-toolkit-release-notes/index.html
- [^11] llama.cpp release b12969: https://github.com/ggml-org/llama.cpp/releases/tag/b12969
- [^12] Qwen4 model-page discussion 62, an ordinary user, about 2026-12-04 (read 2026-12-06): https://huggingface.co/Qwen/Qwen4-35B-A3B/discussions/62
- [^13] gshell.dev, Qwen4 on two RTX 5060 Ti, dated 2026-12-05 (read 2026-12-06): https://gshell.dev/blog/qwen4-35b-rtx-5060-ti/
- Cache folders: https://github.com/ggml-org/llama.cpp/blob/master/common/common.cpp (`LLAMA_CACHE`), https://huggingface.co/docs/huggingface_hub/package_reference/environment_variables (`HF_HOME`)
