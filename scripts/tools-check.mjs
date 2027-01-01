// Logic tests for the client-side tools in js/tools.js.
//   node scripts/tools-check.mjs   (or: npm run tools:test)
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const T = require('../js/tools.js');

let failures = 0;
function eq(actual, expected, label) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (ok ? '' : ` — got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`));
  if (!ok) failures++;
}

// word counter
const s = T.countText('The cat sat. The cat ran fast!\n\nDogs bark.');
eq(s.words, 9, 'word count');
eq(s.sentences, 3, 'sentence count');
eq(s.paragraphs, 2, 'paragraph count');
eq(T.countText('').words, 0, 'empty text');
eq(s.keywords[0], { word: 'cat', count: 2, density: 22.2 }, 'keyword density');

// percentage calculator
eq(T.percentage('grade', 42, 50).text, '42 / 50 = 84% (B)', 'grade percentage');
eq(T.percentage('of', 15, 200).value, 30, '15% of 200');
eq(T.percentage('what', 30, 120).value, 25, '30 is 25% of 120');
eq(T.percentage('change', 80, 92).value, 15, 'percentage change +15%');
eq(!!T.percentage('what', 1, 0).error, true, 'divide-by-zero guarded');
eq(T.letterGrade(93), 'A', 'letter grade A');
eq(T.letterGrade(59), 'F', 'letter grade F');

// GPA goal
const g = T.gpaGoal({ currentGpa: 3.2, creditsDone: 60, targetGpa: 3.5, creditsPlanned: 60 });
eq(g.needed, 3.8, 'GPA needed 3.8');
eq(g.feasible, true, 'GPA goal feasible');
const impossible = T.gpaGoal({ currentGpa: 2.0, creditsDone: 90, targetGpa: 3.9, creditsPlanned: 30 });
eq(impossible.feasible, false, 'impossible GPA goal flagged');
eq(impossible.maxReachable, 2.5, 'max reachable GPA');
eq(!!T.gpaGoal({ currentGpa: 5, creditsDone: 10, targetGpa: 3.5, creditsPlanned: 10 }).error, true, 'out-of-scale GPA guarded');

// exam countdown / plan
const plan = T.examPlan({ examDate: '2027-01-15', today: '2027-01-01', hoursPerDay: 2, topics: ['A', 'B', 'C'] });
eq(plan.daysLeft, 14, 'days left');
eq(plan.plan.length, 14, 'plan covers study days (exam day excluded)');
eq(plan.plan[13].focus.includes('Light review'), true, 'last day is light review');
eq(plan.totalHours, 28, 'total hours (last day capped at 2)');
const past = T.examPlan({ examDate: '2020-01-01', today: '2027-01-01', hoursPerDay: 2, topics: [] });
eq(!!past.error, true, 'past exam date guarded');
const today = T.examPlan({ examDate: '2027-01-01', today: '2027-01-01', hoursPerDay: 2, topics: [] });
eq(today.daysLeft, 0, 'exam today');

// quiz maker
const quiz = T.parseQuiz('Capital of Japan? | Tokyo\nGold symbol :: Au\nbad line without answer\n2+2?\t4');
eq(quiz.length, 3, 'quiz parsing (|, ::, tab; junk line skipped)');
eq(T.checkAnswer(' tokyo. ', 'Tokyo'), true, 'answer check ignores case/punctuation');
eq(T.checkAnswer('Kyoto', 'Tokyo'), false, 'wrong answer rejected');
eq(T.checkAnswer('', 'Tokyo'), false, 'empty answer rejected');

// Cornell notes markdown
const md = T.cornellMarkdown({
  title: 'Photosynthesis', subject: 'Biology', date: '2027-01-01',
  rows: [{ cue: 'Where?', note: 'Chloroplasts | leaves' }, { cue: '', note: '' }],
  summary: 'Plants make glucose.'
});
eq(md.includes('| Where? | Chloroplasts \\| leaves |'), true, 'cornell row + pipe escaping');
eq(md.includes('## Summary'), true, 'cornell summary');


// spaced repetition
const sr = T.spacedRepetition({ startDate: '2027-01-01', examDate: '2027-01-31', cards: 120 });
eq(sr.sessions.map(x => x.dayOffset), [0, 1, 3, 7, 14, 29], 'spaced ladder + exam eve');
eq(sr.sessions[5].date, '2027-01-30', 'final review is exam eve, not exam day');
const srShort = T.spacedRepetition({ startDate: '2027-01-01', examDate: '2027-01-08', cards: 60 });
eq(srShort.sessions[srShort.sessions.length - 1].date, '2027-01-07', 'short ladder compressed to exam eve');
eq(!!T.spacedRepetition({ startDate: '2027-01-02', examDate: '2027-01-01', cards: 10 }).error, true, 'exam before start guarded');
eq(!!T.spacedRepetition({ startDate: '2027-01-01', examDate: '2027-02-01', cards: 0 }).error, true, 'zero cards guarded');

// night before exam
const nb = T.nightBeforePlan({ examTime: '09:00', sleepHours: 8 });
eq(nb.bedTime, '22:30', 'lights out for 9am exam');
eq(nb.wakeTime, '06:30', 'wake 2.5h before exam');
eq(nb.steps[nb.steps.length - 1].time, '09:00', 'last step is exam start');
eq(!!T.nightBeforePlan({ examTime: 'nine' }).error, true, 'bad exam time guarded');

// study schedule generator
const ss = T.studySchedule({ subjects: ['Maths:2', 'Biology', 'History'], hoursPerDay: 2, daysPerWeek: 5 });
eq(ss.hoursPerWeek, 10, 'weekly hours');
eq(ss.week.length, 5, 'five study days');
eq(ss.week[0].blocks[0], { subject: 'Maths', minutes: 60 }, 'double-weight subject gets double time');
eq(ss.week.every(d => d.totalMinutes === 120), true, 'every day totals the daily hours');
eq(!!T.studySchedule({ subjects: [], hoursPerDay: 2, daysPerWeek: 5 }).error, true, 'no subjects guarded');

console.log(failures ? `\n${failures} failure(s)` : '\nall tool logic tests passed');
process.exit(failures ? 1 : 0);
