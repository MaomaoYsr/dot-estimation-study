# Dot Estimation Study

A five-minute online experiment for CS 5306 / INFO 5306 Project 3 (Shengran Yang, Amy Oduor).

Participants see 8 dot pictures (80–150 dots) for 3 seconds each and type how many dots they saw.
They are randomly split into three groups that differ only in the example number in the instructions
and answer box: `e.g., 40`, no example, or `e.g., 300`. We test whether that example number biases
individual estimates, and whether the bias is still there after combining each group's answers.

## Files

| Path | What it is |
|---|---|
| `index.html` | The study page (served by GitHub Pages). Settings are at the top of the script. |
| `stimuli/` | 1 practice picture (60 dots) and 8 test pictures (80, 90 … 150 dots). |
| `backend/Code.gs` | Google Apps Script that stores data in a Google Sheet and balances the groups. |
| `tools/make_stimuli.py` | Regenerates the pictures (fixed seed 5306). |
| `tools/answer_key.csv` | True dot count of every picture. |

## Links

- Study: `https://maomaoysr.github.io/dot-estimation-study/`
- Test run (marked `is_test = 1`, not counted): add `?debug=1`, optionally `&cond=low|control|high`
- Prolific: `…/dot-estimation-study/?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}`
