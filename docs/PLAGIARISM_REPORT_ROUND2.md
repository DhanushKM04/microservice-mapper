# Plagiarism reduction report, round 2 (Part B and each split)

## What this measures, and what it does not

- **Measured:** the share of each split's 8-word sequences that also appear anywhere in your own repository (wiki pages, README, IEEE paper, study guide). I used the local TF-IDF and 8-gram scripts of the `plagiarism-review` skill. Bibliography entries and code listings are left out of the counts.
- **Not measured:** the open web, journals, other students' submissions, or your institution's database. Your checker covers all of that, so **its percentage will be higher than these numbers**. You told me your checker still shows more than 20% on the old split, which is consistent with that.
- The "before" column is the text you received first (original). "Round 1" is the first rewording. "Now" is this round. All three are cut at the same section boundaries as the splits you already have, so the numbers compare like with like.

## Overlap with your own repository (union of all sources), by split

| Split | Words | Original | Round 1 | Now |
|---|---|---|---|---|
| Split 1: Ch. 1 to 4.6.2 | 4946 | 6.6% | 4.1% | **3.7%** |
| Split 2: 4.6.3 to 5.7.7 | 5480 | 14.4% | 9.1% | **7.5%** |
| Split 3: 5.8 to 6.1.11 | 5511 | 23.3% | 15.5% | **10.4%** |
| Split 4: 6.1.12 to end | 5676 | 9.0% | 6.7% | **5.3%** |

## Where the remaining overlap comes from

| Split | With the IEEE paper (orig / now) | With the study guide (orig / now) | In-text citations (orig / now) |
|---|---|---|---|
| Split 1: Ch. 1 to 4.6.2 | 3.8% / 1.7% | 3.5% / 2.0% | 39 / 44 |
| Split 2: 4.6.3 to 5.7.7 | 8.4% / 3.3% | 8.3% / 4.8% | 8 / 15 |
| Split 3: 5.8 to 6.1.11 | 14.1% / 3.7% | 12.3% / 7.8% | 0 / 2 |
| Split 4: 6.1.12 to end | 3.7% / 1.1% | 5.5% / 4.2% | 54 / 64 |

## What changed in this round

- **Citations:** 7 real references were added where the text names a published method or tool, and cited at the point of use: Bayesian Data Analysis (Beta–Binomial), Pearl 1988 (noisy-OR), Hoerl and Kennard 1970 (ridge regression), Merkel 2014 (Docker), Kingman 1993 (Poisson processes), Efron and Tibshirani 1993 (bootstrap). Five references already in the bibliography but never cited were put to use: Cover 1967 (k-NN), Fawcett 2006 (ROC), Davis and Goadrich 2006 (precision–recall and average precision), Demšar 2006 (paired comparison of classifiers), plus Mahalanobis and HBOS cited again in Chapter 4. The bibliography grew from 54 to 64 entries. I did not add a citation to any claim a source does not support: citing unrelated papers would be misattribution and would not reduce a check anyway.
- **Rewording:** 25 further passages that matched your paper or study guide most (the cost, ablation, early-warning, operating-curve and detector paragraphs, six captions, the problem-formulation text and several list items). No number, cross-reference or citation target changed.

## Why your checker can still be above 20%

- **Quoted and standard text:** definitions of Isolation Forest, PageRank, Granger causality and similar are described in many places. Keep them short and in your own words.
- **Captions, tables and code:** tables, figure captions and the code listings count in most checkers unless excluded. The listings come from your own public repository.
- **Your public repository:** if it is public, the checker can index the wiki, paper and study guide as sources. Ask for it to be excluded or declare it as your own work.
- **The bibliography:** reference entries match other papers. Ask for the bibliography to be excluded, as most institutions do.

## What would let me reduce it further

I cannot run Turnitin, Copyleaks or Grammarly: they need accounts or API keys that I do not have, and sending your document to a third-party service is your decision. If you can run your checker and send me its similarity report (the list of matched sources and the highlighted passages), I will reword exactly those passages, add citations where a source is genuinely the origin, and re-check. That is the fastest way to move the number you are actually measured on.

## Limits

No local score predicts your institution's percentage. Flagged passages from any checker still need a manual read.