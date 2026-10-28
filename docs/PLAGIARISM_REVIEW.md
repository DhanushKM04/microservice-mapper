# Originality self-check of Part B (plagiarism-review workflow)

Tool added to the workflow: `plagiarism-review` (bgreenwell/claude-plugins), installed as a skill. It is a pre-submission self-check. It is **not** a replacement for the institution's checker and has no access to Turnitin or paywalled databases.

## What ran

| Layer of the skill | Status |
|---|---|
| Local TF-IDF cosine similarity | Ran: Part B against 90 documents (the repository's wiki, README, paper, study guide, your handwritten PDF) |
| Local 8-gram overlap (Jaccard) | Ran against the top candidates |
| Web verification | Done by hand with web search: six distinctive sentences from Chapters 2 and 4, no verbatim matches found. The skill's own script needs a Google API key, which this session does not have |
| Citation review | Done: all in-text citations resolve to the 54 references, no unresolved or uncited entries |
| LLM style pass (gemini-cli) and Copyleaks/Grammarly APIs | Not run: no keys or CLI available |

## Results

- **Your handwritten PDF:** 19.7% of 8-grams shared, as expected (it is the same report, reworded).
- **Repository wiki, README, study guide:** 0.01% to 0.2% shared 8-grams. Minimal overlap. (The raw cosine scores of 25 to 55% only reflect shared technical vocabulary and are not evidence of copying.)
- **`paper/main.tex` (the team's IEEE paper, in the repo):** 5.7% of 8-grams shared (1,578 common 8-grams). This is the one real finding. The overlap sits in Chapter 4 (20% of its 8-grams) and Chapter 6 (15%), mostly figure and table captions and one methodology paragraph.

## The 15 paragraphs with at least 50% overlap with the paper

| Section | Overlap | Starts with |
|---|---|---|
| 4.6.5 | 51% | A robust one-sided -score per metric (median and MAD, bad direction only) gives a rule score  n |
| 4.10.2 | 87% | Faults arrive by a non-homogeneous Poisson process whose rate follows the load, each with a cla |
| 4.10.3 | 56% | To enlarge the sample, a generator writes runs in the identical recorded format. It combines th |
| 4.10.6 | 50% | Each recorded run contains two fault campaigns that both number their faults from one. The ledg |
| 6.1.4 | 59% | Table 6.3: Detection and root cause in one harness (point estimates with 95% bootstrap interval |
| 6.1.4 | 94% | Figure 6.4: Operating curves. Sweeping the alarm threshold of each engine traces detection rate |
| 6.1.4 | 68% | Figure 6.6: Caught-and-named rate by fault class (percent;  faults per class), for four rankers |
| 6.1.6 | 88% | Figure 6.7: Detection delay after fault onset as a cumulative distribution (symmetric-log axis) |
| 6.1.7 | 82% | Figure 6.8: Ablation of the corrected ML engine. Each bar removes one mechanism from the full e |
| 6.1.8 | 92% | Figure 6.9: Amplification study on soft faults (106 per level). (a) Caught-and-named rate of fo |
| 6.1.9 | 91% | Figure 6.10: Who-is-next prediction on the synthetic held-out set. (a) Reliability diagram with |
| 6.1.10 | 92% | Figure 6.11: Call directions. (a) Share of observed true-call pairs oriented correctly, wrongly |
| 6.1.11 | 93% | Figure 6.13: Fault-type diagnosis. (a) Confusion matrix (counts; shading is row-normalised) of  |
| 6.1.13 | 92% | Figure 6.15 shows three real incidents, chosen by class before looking at the outcome. In (a) a |
| 6.1.13 | 96% | Figure 6.15: Three real incidents. Heat maps show the ML level of the most relevant services; t |

## What this means

- Copying from your own paper is self-overlap, not plagiarism of someone else, but a checker that indexes the public repository will flag it. Either ask for the repository and the paper to be excluded, mention that the report extends the team's own paper, or reword these paragraphs and captions.
- Because you are writing Part B by hand, the reworded text will remove most of this overlap on its own. Start with the paragraphs above.
- Everything else in Part B shows minimal overlap with the repository and with the web samples I could check.

## Limits

No percentage from this review predicts the institutional checker's number. Passages flagged by any checker still need a manual read.

## After rewording (second run, same scripts)

I reworded the passages that overlapped most with `paper/main.tex`: 17 figure and table captions, the fault-injection paragraph and the case-study paragraph (Chapters 4 and 6), and ten methodology and results paragraphs (operating contracts, call directions, rule score and facts, early warning, systems, synthetic generator, measurement bugs, who-is-next, directions, trend forecast). No number, citation or cross-reference changed.

| Measure (Part B against `paper/main.tex`) | Before | After |
|---|---|---|
| Common 8-grams | 1,578 | 741 |
| Jaccard similarity of 8-grams | 5.65% | 2.55% |
| Paragraphs with 50% or more overlap | 15 | 0 |

Overlap with the repository wiki, README and study guide stays minimal (22 to 53 common 8-grams each). What remains against the paper is mostly standard terminology, formulas and numbers that the two documents share because they describe the same experiments.
