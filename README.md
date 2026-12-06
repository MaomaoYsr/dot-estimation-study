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

## Completion codes

Everyone who opens the plain link gets a code that is different for each person, such as `DOT-7K2M-9QXP`,
on the last page, with a Copy button. They send it to whoever gave them the link.
The same code is stored in the `submission_id` column of `participants` and `trials`, so a code someone sends
can be looked up in the sheet. If the person opens the link again in the same browser, the
"You have already taken part" page shows their code again.
People who arrive from Prolific (with a completion link set) are sent back to Prolific instead.

## Getting exactly 30 / 30 / 30 valid participants

A participant is **valid** when they finish and pass the attention check.
`backend/Code.gs` sets `QUOTA_PER_GROUP = 30` and `HOLD_MINUTES = 20`.

- Opening the page reserves a place in the least-filled group that still has room.
- A group is full when valid finishers + people still in progress reach 30.
  Someone who fails the attention check does not use a place, so that group keeps recruiting.
  Someone who leaves without finishing frees their place after 20 minutes.
- When all three groups are full, new visitors see "This study is now full".
- The `summary` tab of the sheet shows, per group: valid, failed the attention check,
  in progress now, and valid still needed.
- Analyse participants with `is_test = 0` and `within_quota = 1`: exactly 30 valid per group.
  Failed checks, and the rare person who finishes after their place was given away, are saved with
  `within_quota = 0`.
- Test runs (`?debug=1` or `?cond=…`) never use a place.

**Prolific:** because failed checks are replaced, more than 90 people may need to take part.
Set the number of places a little higher (for example 100). When the `summary` tab shows
"Valid still needed" = 0 for every group, stop the study on Prolific; anyone who opens the
link after that sees the "study is full" page and is asked to return it.
