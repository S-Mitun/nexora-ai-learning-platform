# Graded answers for the answer coach (26R)

**Status: not measured.** The plan asks for 40 long answers graded by a person. None exist yet. Until they do, the app
says "Marks are a guide" and nobody may quote an agreement number.

## Where the file goes
`<NEXORA_DATA_DIR>/answer_coach/graded_answers.jsonl`, outside git, because it holds students' work. One answer per
line, UTF-8. Use a short code for the student and the teacher, not a name.

## One line
| Field | What it is |
|---|---|
| `id` | a short code, used once |
| `board` | `anna_university`, `cbse` or `other` |
| `marks` | marks of the question, 1 to 30 |
| `level` | `easy`, `moderate`, `difficult` or `advanced` |
| `language` | `en`, `ta` or `te` |
| `subject` | subject name |
| `question` | the question as the student saw it |
| `key_points` | list of `{"point": "...", "marks": 2, "evidence": "..."}`. The marks add up to `marks`. `evidence` is the line of the book or slide that proves the point |
| `model_answer` | the answer the teacher would accept |
| `student_answer` | what the student wrote, not corrected |
| `human` | `{"grader": "T1", "total": 3, "points": [2, 1, 0]}`. `points` is optional: one number per key point, adding up to `total` |
| `human_2` | optional, the same from a second teacher who did not see the first marks |

## Rules for a fair test
1. Real answers from real students, graded by a person before seeing the coach's marks.
2. At least 40, from more than one subject, with weak, average and strong answers, and with 2, 5, 13 and 15 marks.
3. Two teachers for at least 10 of them, so the coach can be compared with how far two people agree.
4. Do not change the marker's instructions after looking at these answers. If they must change, collect new answers.

## Commands
```bash
python -X utf8 ml/answer_coach/eval.py --check   # checks the file, no AI calls
python -X utf8 ml/answer_coach/eval.py           # marks all answers, writes ml/answer_coach/report.json
```
With fewer than 40 usable answers the script stops and writes nothing.
