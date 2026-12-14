# Facts for the slides

Every number below was read again from the code, the saved test results or the live database on 2026-12-14.
Mark each feature on the slides as **Working**, **In progress** or **Planned**.

## Numbers you can say

| Say this | Where it comes from |
|---|---|
| 714 subjects from official syllabus documents are stored | live database: 714 subjects, from 44 of the 45 stored official sources |
| The question checker stops 99.5 % of broken questions and keeps 99.2 % of good ones | `ml/practice_quality/report.json`, 1,697 science questions, each also broken in 4 ways |
| It now stops 98.6 % of wrong answer keys, before it was 75 % | `ml/practice_quality/tune_report.json`, 843 questions that were never used for tuning |
| Our own text level model is right for 89 of 100 new passages, before it was 84. Say with it: the levels are set by the kind of source (Simple Wikipedia to arXiv), and on teacher-written levels the step is small (0.63 to 0.65) | `ml/level_classifier/report_v3.json`, 351 English passages and 567 teacher-written texts |
| A Tamil question finds the right English page in the top 3 for 90 of 100 questions, a Telugu question for 91 of 100 | `ml/retrieval_tune/report.json`, 100 test questions per language |
| Without our two-language search it was 40 and 28 of 100 | the same file |
| Subnetting answers are worked out by code, not by AI, and agree with Python's own network library | `frontend/src/features/labs/engine/subnetCases.json`, see the lab tests |
| The Gap Map and the subnetting lab use no AI at all | `backend/app/gaps/`, `frontend/src/features/labs/` |

## Slide 2: the study, in words its source supports
> In a field experiment with nearly 1,000 high school maths students, a plain ChatGPT-style chatbot raised practice
> grades by 48 %. After it was taken away, those students scored 17 % lower than students who never had it. A tutor
> with safeguards raised practice grades by 127 % and largely reduced that harm.

Source: Bastani and others, "Generative AI without guardrails can harm learning: Evidence from high school
mathematics", PNAS 122(26), 2025, DOI 10.1073/pnas.2422633122. Checked against the abstract, not the full paper.
Two corrections to the report: the abstract says the students did worse "on their own" and does not use the word
"exam", and it says the harm was "largely mitigated", not avoided. It gives no later score for the safeguarded tutor.
The other studies in the report (0.41, 0.42, 0.72 and so on) were not checked: open the source before you quote one.

## Numbers that changed since the report
| The report says | Use instead |
|---|---|
| 93.7 % of broken questions stopped | 99.5 % |
| Tamil 0.83, Telugu 0.87 | 0.90 and 0.91 (this version) |
| 714 subjects from 45 sources | 714 subjects from 44 sources |
| Labs: no code yet | 20 labs exist, and the subnetting lab runs the student's mistake |

## Say these limits first
| Topic | The honest sentence |
|---|---|
| Do students learn more? | "We have not proved it yet. Our classmate test is next." |
| Matching files to topics | "Tested on one real slide deck only. Our model alone finds 6 of its 44 page links, so the student confirms the links." |
| What a student knows | "We use published starting values. We have too few real answers to train our own." |
| Test questions | "They come from public science and Wikipedia question sets, not from our own lecture files." |
| Alone Score | "Alone means no help was used inside Nexora. We cannot see help from outside." |
| Wrong answer keys | "About 2 in 100 can still pass the first check. A second model solves the question too, and students can report it. Lab questions are calculated, so their keys are exact." |

## Do not say
"First in the world" · "works for every subject" · "improves marks" · "fully accurate" · any exam weight of a topic
(no past papers are stored) · that the lab exists for other topics than subnetting in this form.

## The demo in five minutes
1. **Gap Map**, Networking and Communication. Most topics say "No notes": that is true, only the syllabus is uploaded.
2. **Subnetting** → the lab: 63 computers, choose /26 on purpose.
3. Run it: computer 63 gets 192.168.10.63, the broadcast address, and fails. The lab names the mistake.
4. Fix it with the slider (/25, 126 usable), then solve 50, 25 and 10 computers: .0/26, .64/27, .96/28.
5. Back to the Gap Map: "Right now. Check again from ..." It is not green yet, and that is the point.
6. Ask one question in Tamil and open the cited English page.

Steps 1 to 5 need no AI. The database changes that step 5 needs are applied since 2026-12-14.
In the first account Subnetting is **Solid** (12 of 13 right). In the new demo account it is "Check later" until 16 December:
run the lab with a wrong answer and it turns red again. Step 6 needs an uploaded file in the account you show.
