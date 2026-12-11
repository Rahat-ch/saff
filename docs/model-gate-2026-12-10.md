# Model gate: tilawa v3 on mosque audio (2026-12-10)

Tilawa `@tilawa/core` 2.4.0 v3 models were run through Node (`onnxruntime-node`) on the 20 labelled
mosque recordings from the October eval. Audio was pushed in 1 s chunks, like a live mic. Scoring used the
same scorer and labels as October; the harness stays outside this repo (prior work, disclosed).

| model | condition | verse P | verse R | verse R (fill gaps 8) |
|---|---|---|---|---|
| tilawa v3 lite (25 MB) | far-field (8) | 98.7 | 89.3 | 92.9 |
| tilawa v3 lite | all (20) | 97.5 | 93.9 | 95.0 |
| tilawa v3 full (68 MB) | far-field (8) | 97.5 | 93.5 | 94.7 |
| tilawa v3 full | all (20) | 97.6 | 95.2 | 95.6 |
| October pick: FastConformer CTC | far-field (8) | 100.0 | 73.4 | 87.6 |

Speed on an Apple Silicon Mac: real-time factor 0.024 (lite) and 0.032 (full).

**Decision:** build on tilawa v3. It beats FastConformer on far-field recall by 16-20 points.
Surah precision is lower (84-86%): occasional single-ayah stray locks in another surah. The app
should drop isolated one-ayah runs from the summary.

Four new Islamic Center of Frisco recordings were also run; draft labels are in
`recordings/icf/labels.txt` (not committed) for Rahat to confirm.
