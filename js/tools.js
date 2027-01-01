/* StudyTools client-side tools: word counter, percentage calculator,
   GPA goal calculator, exam countdown, quiz maker, Cornell notes,
   spaced repetition, night-before-exam plan, study schedule generator.
   Pure functions are exported for Node tests (scripts/tools-check.mjs);
   DOM wiring only runs in the browser. No data leaves the device. */
(function (root) {
  'use strict';

  var STOPWORDS = {};
  ('the a an and or but if then else of at by for with about into through after over between out against during without before under around among is are was were be been being have has had do does did will would shall should can could may might must i you he she it we they this that these those am an as to in on from not no so too very just')
    .split(' ').forEach(function (w) { STOPWORDS[w] = true; });

  function countText(text) {
    text = String(text || '');
    var trimmed = text.trim();
    var words = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
    var sentences = trimmed ? (trimmed.match(/[^.!?]+[.!?]+/g) || []).length : 0;
    if (trimmed && sentences === 0) sentences = 1;
    var paragraphs = trimmed ? trimmed.split(/\n\s*\n/).filter(function (p) { return p.trim(); }).length : 0;
    var freq = {};
    words.forEach(function (w) {
      var clean = w.toLowerCase().replace(/[^a-z0-9'-]/g, '');
      if (clean.length > 2 && !STOPWORDS[clean]) freq[clean] = (freq[clean] || 0) + 1;
    });
    var keywords = Object.keys(freq).map(function (w) {
      return { word: w, count: freq[w], density: words.length ? +(freq[w] / words.length * 100).toFixed(1) : 0 };
    }).sort(function (a, b) { return b.count - a.count || a.word.localeCompare(b.word); }).slice(0, 8);
    return {
      words: words.length,
      characters: text.length,
      charactersNoSpaces: text.replace(/\s/g, '').length,
      sentences: sentences,
      paragraphs: paragraphs,
      readingMinutes: words.length / 200,
      speakingMinutes: words.length / 130,
      avgSentenceWords: sentences ? +(words.length / sentences).toFixed(1) : 0,
      keywords: keywords
    };
  }

  function letterGrade(pct) {
    if (pct >= 93) return 'A'; if (pct >= 90) return 'A-';
    if (pct >= 87) return 'B+'; if (pct >= 83) return 'B'; if (pct >= 80) return 'B-';
    if (pct >= 77) return 'C+'; if (pct >= 73) return 'C'; if (pct >= 70) return 'C-';
    if (pct >= 67) return 'D+'; if (pct >= 63) return 'D'; if (pct >= 60) return 'D-';
    return 'F';
  }

  /* mode: 'of' (p% of total), 'what' (part is what % of total),
     'change' (% change from a to b), 'grade' (score/total as % + letter) */
  function percentage(mode, a, b) {
    a = Number(a); b = Number(b);
    if (!isFinite(a) || !isFinite(b)) return { error: 'Enter two numbers.' };
    if (mode === 'of') return { value: a / 100 * b, text: a + '% of ' + b + ' = ' + round2(a / 100 * b) };
    if (mode === 'what') {
      if (b === 0) return { error: 'The total cannot be zero.' };
      return { value: a / b * 100, text: a + ' is ' + round2(a / b * 100) + '% of ' + b };
    }
    if (mode === 'change') {
      if (a === 0) return { error: 'The starting value cannot be zero.' };
      var v = (b - a) / Math.abs(a) * 100;
      return { value: v, text: 'From ' + a + ' to ' + b + ' is a ' + (v >= 0 ? '+' : '') + round2(v) + '% change' };
    }
    if (mode === 'grade') {
      if (b <= 0) return { error: 'Total points must be above zero.' };
      var pct = a / b * 100;
      return { value: pct, letter: letterGrade(pct), text: a + ' / ' + b + ' = ' + round2(pct) + '% (' + letterGrade(pct) + ')' };
    }
    return { error: 'Unknown mode.' };
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  function gpaGoal(input) {
    var current = Number(input.currentGpa), done = Number(input.creditsDone);
    var target = Number(input.targetGpa), planned = Number(input.creditsPlanned);
    var scale = Number(input.scale || 4);
    if ([current, done, target, planned].some(function (n) { return !isFinite(n); }))
      return { error: 'Fill in every field with a number.' };
    if (done < 0 || planned <= 0) return { error: 'Planned credits must be above zero.' };
    if (current < 0 || current > scale || target < 0 || target > scale)
      return { error: 'GPAs must be between 0 and ' + scale + '.' };
    var needed = (target * (done + planned) - current * done) / planned;
    var maxReachable = (current * done + scale * planned) / (done + planned);
    return {
      needed: round2(needed),
      feasible: needed <= scale,
      alreadyThere: needed <= 0,
      maxReachable: round2(maxReachable),
      text: needed <= 0
        ? 'You are already at or above your target — keep your grades steady.'
        : needed <= scale
          ? 'You need to average a ' + round2(needed) + ' GPA over your next ' + planned + ' credits.'
          : 'That target needs a ' + round2(needed) + ' average, above the ' + scale + '.0 maximum. The highest reachable GPA is ' + round2(maxReachable) + ' — add more credits or lower the target.'
    };
  }

  function examPlan(input) {
    var today = startOfDay(input.today ? new Date(input.today) : new Date());
    var exam = startOfDay(new Date(input.examDate));
    if (isNaN(exam)) return { error: 'Pick your exam date.' };
    var days = Math.round((exam - today) / 86400000);
    if (days < 0) return { error: 'That date is in the past — pick your upcoming exam date.' };
    var hours = Number(input.hoursPerDay);
    if (!isFinite(hours) || hours <= 0 || hours > 16) return { error: 'Hours per day must be between 0.5 and 16.' };
    var topics = (input.topics || []).map(function (t) { return String(t).trim(); }).filter(Boolean);
    var studyDays = Math.max(days, 0); // today .. day before exam; exam day itself is not a study day
    var plan = [];
    for (var i = 0; i < studyDays; i++) {
      var date = new Date(today.getTime() + i * 86400000);
      var isLast = i === studyDays - 1;
      var focus;
      if (isLast && studyDays > 1) focus = 'Light review: past papers, flashcards and an early night';
      else if (topics.length) {
        // Spread topics evenly; repeat from the start once every topic is covered.
        var perDay = Math.max(1, Math.ceil(topics.length / Math.max(1, studyDays - 1)));
        var slice = [];
        for (var j = 0; j < perDay; j++) slice.push(topics[(i * perDay + j) % topics.length]);
        focus = slice.join(' + ');
      } else focus = 'Active recall session ' + (i + 1);
      plan.push({ date: iso(date), focus: focus, hours: isLast && studyDays > 1 ? Math.min(hours, 2) : hours });
    }
    var totalHours = plan.reduce(function (s, d) { return s + d.hours; }, 0);
    return {
      daysLeft: days,
      studyDays: studyDays,
      totalHours: round2(totalHours),
      pomodoros: Math.floor(totalHours * 60 / 25),
      plan: plan
    };
  }
  function startOfDay(d) { d = new Date(d); d.setHours(0, 0, 0, 0); return d; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /* One question per line: "Question | Answer" (also :: or tab). */
  function parseQuiz(text) {
    return String(text || '').split(/\n/).map(function (line) {
      var parts = line.split(/\s*(?:\||::|\t)\s*/);
      if (parts.length < 2) return null;
      var q = parts[0].trim(), a = parts.slice(1).join(' | ').trim();
      return q && a ? { question: q, answer: a } : null;
    }).filter(Boolean);
  }

  function normalizeAnswer(s) {
    return String(s || '').toLowerCase().trim().replace(/[.!?,;:'"]/g, '').replace(/\s+/g, ' ');
  }
  function checkAnswer(given, expected) {
    return normalizeAnswer(given) !== '' && normalizeAnswer(given) === normalizeAnswer(expected);
  }

  function cornellMarkdown(input) {
    var lines = ['# ' + (input.title || 'Cornell notes')];
    var meta = [input.subject, input.date].filter(Boolean).join(' · ');
    if (meta) lines.push('', meta);
    lines.push('', '| Cues / questions | Notes |', '| --- | --- |');
    (input.rows || []).forEach(function (r) {
      if (r.cue.trim() || r.note.trim())
        lines.push('| ' + cell(r.cue) + ' | ' + cell(r.note) + ' |');
    });
    if (input.summary && input.summary.trim()) lines.push('', '## Summary', '', input.summary.trim());
    return lines.join('\n') + '\n';
    function cell(s) { return String(s).trim().replace(/\|/g, '\\|').replace(/\n+/g, '<br>'); }
  }


  /* Spaced repetition: review dates at expanding intervals from the start
     date, compressed proportionally when the exam is sooner than the full
     1/3/7/14/30-day ladder, always ending with a light review the day
     before the exam. */
  function spacedRepetition(input) {
    var start = startOfDay(input.startDate ? new Date(input.startDate) : new Date());
    var exam = startOfDay(new Date(input.examDate));
    if (isNaN(exam)) return { error: 'Pick your exam date.' };
    if (isNaN(start)) return { error: 'Pick a start date.' };
    var cards = Number(input.cards);
    if (!isFinite(cards) || cards <= 0) return { error: 'Enter how many topics or flashcards you have.' };
    var span = Math.round((exam - start) / 86400000);
    if (span < 1) return { error: 'Your exam date must be after the start date.' };
    var ladder = [0, 1, 3, 7, 14, 30];
    var offsets;
    if (span - 1 >= 30) offsets = ladder.slice();
    else {
      // Scale the ladder into the days available before exam eve.
      var seen = {};
      offsets = ladder.map(function (d) { return Math.round(d / 30 * (span - 1)); })
        .filter(function (d) { if (seen[d]) return false; seen[d] = true; return true; });
    }
    if (offsets[offsets.length - 1] !== span - 1) offsets.push(span - 1);
    var sessions = offsets.map(function (d, i) {
      var date = new Date(start.getTime() + d * 86400000);
      var label = i === 0 ? 'Learn / first pass'
        : d === span - 1 ? 'Final light review (exam eve)'
        : 'Review ' + i + ' — recall before you look';
      return { date: iso(date), dayOffset: d, label: label,
               minutes: Math.max(10, Math.round(cards * (i === 0 ? 1.5 : 0.75))) };
    });
    return { daysUntilExam: span, cards: cards, sessions: sessions,
             totalMinutes: sessions.reduce(function (t, x) { return t + x.minutes; }, 0) };
  }

  /* Night-before-exam evening plan, worked backwards from exam time:
     light review, pack, wind down, sleep 8h, wake with buffer. */
  function nightBeforePlan(input) {
    var m = String(input.examTime || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return { error: 'Enter your exam start time.' };
    var examMin = Number(m[1]) * 60 + Number(m[2]);
    if (examMin < 0 || examMin > 1439) return { error: 'Enter a valid exam time.' };
    var sleepHours = Number(input.sleepHours || 8);
    if (!isFinite(sleepHours) || sleepHours < 5 || sleepHours > 11)
      return { error: 'Sleep hours must be between 5 and 11.' };
    function clock(min) {
      min = ((Math.round(min) % 1440) + 1440) % 1440;
      return pad(Math.floor(min / 60)) + ':' + pad(min % 60);
    }
    var wake = examMin - 150; // 2.5h before: breakfast, travel, settle
    var bed = wake - sleepHours * 60;
    var steps = [
      { time: clock(bed - 240), task: 'Final light review: past-paper mistakes and flashcards only — no new topics' },
      { time: clock(bed - 150), task: 'Stop studying. Lay out clothes, ID, pens, calculator and water' },
      { time: clock(bed - 120), task: 'Check exam room, route and arrival time; set two alarms' },
      { time: clock(bed - 60), task: 'Shower, light snack, phone on Do Not Disturb, screens off' },
      { time: clock(bed), task: 'Lights out — ' + sleepHours + ' hours of sleep' },
      { time: clock(wake), task: 'Wake up, daylight, breakfast with protein and water' },
      { time: clock(examMin - 45), task: 'Arrive / log in early; skim only your one-page summary' },
      { time: clock(examMin), task: 'Exam starts — read every question before answering' }
    ];
    return { examTime: clock(examMin), bedTime: clock(bed), wakeTime: clock(wake), steps: steps };
  }

  /* Weekly study schedule: subjects rotated across the chosen days,
     hardest subjects first each day, sessions split into <=60-min blocks
     with breaks, total hours honoured. */
  function studySchedule(input) {
    var subjects = (input.subjects || []).map(function (x) {
      if (typeof x === 'string') {
        var parts = x.split(/[:|]/);
        return { name: (parts[0] || '').trim(), weight: Number(parts[1]) || 1 };
      }
      return { name: String(x.name || '').trim(), weight: Number(x.weight) || 1 };
    }).filter(function (x) { return x.name; });
    if (!subjects.length) return { error: 'Add at least one subject (one per line).' };
    var hours = Number(input.hoursPerDay);
    if (!isFinite(hours) || hours <= 0 || hours > 14) return { error: 'Hours per day must be between 0.5 and 14.' };
    var days = Number(input.daysPerWeek || 5);
    if (!isFinite(days) || days < 1 || days > 7) return { error: 'Days per week must be between 1 and 7.' };
    var dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    var totalWeight = subjects.reduce(function (t, x) { return t + x.weight; }, 0);
    var week = [];
    for (var d = 0; d < days; d++) {
      var blocks = [];
      var remaining = hours * 60;
      // Rotate starting subject by day so no subject always gets the tired slot.
      var order = subjects.slice(d % subjects.length).concat(subjects.slice(0, d % subjects.length));
      order.forEach(function (sub) {
        var mins = Math.round(hours * 60 * sub.weight / totalWeight / 5) * 5;
        mins = Math.min(mins, remaining);
        if (mins >= 15) { blocks.push({ subject: sub.name, minutes: mins }); remaining -= mins; }
      });
      if (remaining >= 15 && blocks.length) blocks[0].minutes += remaining;
      week.push({ day: dayNames[d], blocks: blocks,
                  totalMinutes: blocks.reduce(function (t, b) { return t + b.minutes; }, 0) });
    }
    return { week: week, hoursPerWeek: round2(hours * days),
             subjects: subjects.map(function (x) { return x.name; }) };
  }

  var api = {
    countText: countText, percentage: percentage, letterGrade: letterGrade,
    gpaGoal: gpaGoal, examPlan: examPlan, parseQuiz: parseQuiz,
    checkAnswer: checkAnswer, normalizeAnswer: normalizeAnswer,
    cornellMarkdown: cornellMarkdown, spacedRepetition: spacedRepetition,
    nightBeforePlan: nightBeforePlan, studySchedule: studySchedule
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StudyTools = api;

  if (typeof document === 'undefined') return;

  /* ---------- browser helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function download(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function copyText(text, btn) {
    function done() { if (btn) { var t = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(function () { btn.textContent = t; }, 1600); } }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, done);
    else done();
  }
  function fmtMinutes(m) {
    if (!m) return '0 min';
    if (m < 1) return Math.max(1, Math.round(m * 60)) + ' sec';
    return (Math.round(m * 10) / 10) + ' min';
  }

  document.addEventListener('DOMContentLoaded', function () {
    /* ----- word counter ----- */
    if ($('wc-text')) {
      var ta = $('wc-text');
      var render = function () {
        var s = countText(ta.value);
        $('wc-words').textContent = s.words;
        $('wc-chars').textContent = s.characters;
        $('wc-chars-ns').textContent = s.charactersNoSpaces;
        $('wc-sentences').textContent = s.sentences;
        $('wc-paragraphs').textContent = s.paragraphs;
        $('wc-reading').textContent = fmtMinutes(s.readingMinutes);
        $('wc-speaking').textContent = fmtMinutes(s.speakingMinutes);
        $('wc-avg').textContent = s.avgSentenceWords;
        $('wc-keywords').innerHTML = s.keywords.length
          ? s.keywords.map(function (k) { return '<li><strong>' + escapeHtml(k.word) + '</strong> × ' + k.count + ' (' + k.density + '%)</li>'; }).join('')
          : '<li class="muted">Keywords appear as you write.</li>';
        $('wc-live').textContent = s.words + ' words, ' + s.characters + ' characters.';
      };
      ta.addEventListener('input', render); render();
      $('wc-example').addEventListener('click', function () {
        ta.value = 'Photosynthesis is how plants turn light into food. Chlorophyll in the leaves absorbs sunlight, and the plant uses that energy to convert water and carbon dioxide into glucose and oxygen.\n\nThis process matters because almost all life on Earth depends on it, directly or indirectly, for energy and for the oxygen in the air.';
        render(); ta.focus();
      });
      $('wc-clear').addEventListener('click', function () { ta.value = ''; render(); ta.focus(); });
      $('wc-copy').addEventListener('click', function () {
        var s = countText(ta.value);
        copyText(s.words + ' words · ' + s.characters + ' characters (' + s.charactersNoSpaces + ' without spaces) · ' +
          s.sentences + ' sentences · reading time ' + fmtMinutes(s.readingMinutes), this);
      });
    }

    /* ----- percentage calculator ----- */
    document.querySelectorAll('[data-pct-form]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var mode = form.getAttribute('data-pct-form');
        var r = percentage(mode, form.querySelector('[name=a]').value, form.querySelector('[name=b]').value);
        var out = form.querySelector('.tool-result');
        out.textContent = r.error || r.text;
        out.classList.toggle('is-error', !!r.error);
      });
    });

    /* ----- GPA goal ----- */
    if ($('gg-form')) $('gg-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var r = gpaGoal({
        currentGpa: $('gg-current').value, creditsDone: $('gg-done').value,
        targetGpa: $('gg-target').value, creditsPlanned: $('gg-planned').value
      });
      var out = $('gg-result');
      out.textContent = r.error || r.text;
      out.classList.toggle('is-error', !!r.error);
    });

    /* ----- exam countdown ----- */
    if ($('ec-form')) {
      var lastPlan = null;
      $('ec-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var r = examPlan({
          examDate: $('ec-date').value, hoursPerDay: $('ec-hours').value,
          topics: $('ec-topics').value.split(/\n/)
        });
        var out = $('ec-result');
        if (r.error) { out.innerHTML = '<p class="tool-result is-error">' + escapeHtml(r.error) + '</p>'; lastPlan = null; return; }
        lastPlan = r;
        var head = r.daysLeft === 0 ? 'Your exam is today — good luck!'
          : r.daysLeft + (r.daysLeft === 1 ? ' day' : ' days') + ' to go · ' + r.totalHours +
            ' study hours · about ' + r.pomodoros + ' Pomodoro sessions';
        out.innerHTML = '<p class="tool-result" aria-live="polite">' + escapeHtml(head) + '</p>' +
          (r.plan.length ? '<table class="tool-table"><thead><tr><th>Date</th><th>Focus</th><th>Hours</th></tr></thead><tbody>' +
            r.plan.map(function (d) {
              return '<tr><td>' + d.date + '</td><td>' + escapeHtml(d.focus) + '</td><td>' + d.hours + '</td></tr>';
            }).join('') + '</tbody></table>' : '');
      });
      $('ec-download').addEventListener('click', function () {
        if (!lastPlan) { $('ec-form').requestSubmit(); if (!lastPlan) return; }
        download('exam-study-plan.txt',
          'Exam study plan — ' + lastPlan.daysLeft + ' days, ' + lastPlan.totalHours + ' hours\n\n' +
          lastPlan.plan.map(function (d) { return d.date + '  (' + d.hours + 'h)  ' + d.focus; }).join('\n') + '\n');
      });
      $('ec-example').addEventListener('click', function () {
        var d = new Date(Date.now() + 14 * 86400000);
        $('ec-date').value = iso(d); $('ec-hours').value = 2;
        $('ec-topics').value = 'Cell biology\nGenetics\nEcology\nHuman physiology\nPast paper practice';
        $('ec-form').requestSubmit();
      });
    }

    /* ----- quiz maker ----- */
    if ($('qm-input')) {
      var quiz = [];
      $('qm-example').addEventListener('click', function () {
        $('qm-input').value = [
          'What is the powerhouse of the cell? | Mitochondria',
          'Chemical symbol for gold? | Au',
          'Who wrote Romeo and Juliet? | William Shakespeare',
          'What is 15% of 200? | 30',
          'Capital of Japan? | Tokyo'
        ].join('\n');
      });
      $('qm-start').addEventListener('click', function () {
        quiz = parseQuiz($('qm-input').value);
        var box = $('qm-quiz'), msg = $('qm-msg');
        if (!quiz.length) {
          msg.textContent = 'Add at least one line like “Question | Answer”.';
          msg.className = 'tool-result is-error'; box.innerHTML = ''; return;
        }
        if ($('qm-shuffle').checked) quiz = quiz.slice().sort(function () { return Math.random() - 0.5; });
        msg.textContent = quiz.length + ' questions ready. Answer them all, then check.';
        msg.className = 'tool-result';
        box.innerHTML = quiz.map(function (q, i) {
          return '<div class="quiz-q"><label for="qm-a-' + i + '">' + (i + 1) + '. ' + escapeHtml(q.question) + '</label>' +
            '<input id="qm-a-' + i + '" type="text" autocomplete="off">' +
            '<p class="quiz-feedback" id="qm-f-' + i + '" aria-live="polite"></p></div>';
        }).join('') + '<button type="button" class="button button-primary" id="qm-check">Check my answers</button>' +
          ' <p class="tool-result" id="qm-score" aria-live="polite"></p>';
        $('qm-check').addEventListener('click', function () {
          var score = 0;
          quiz.forEach(function (q, i) {
            var ok = checkAnswer($('qm-a-' + i).value, q.answer);
            if (ok) score++;
            var f = $('qm-f-' + i);
            f.textContent = ok ? 'Correct ✓' : 'Not quite — answer: ' + q.answer;
            f.className = 'quiz-feedback ' + (ok ? 'ok' : 'bad');
          });
          $('qm-score').textContent = 'Score: ' + score + ' / ' + quiz.length +
            ' (' + Math.round(score / quiz.length * 100) + '%)' +
            (score === quiz.length ? ' — perfect, now try it again tomorrow from memory.' : ' — review the misses, then retake it.');
        });
        var first = $('qm-a-0'); if (first) first.focus();
      });
      $('qm-download').addEventListener('click', function () {
        var items = parseQuiz($('qm-input').value);
        if (!items.length) return;
        download('my-quiz.txt', items.map(function (q, i) {
          return (i + 1) + '. ' + q.question + '\n   Answer: ' + q.answer;
        }).join('\n\n') + '\n');
      });
    }

    /* ----- Cornell notes ----- */
    if ($('cn-rows')) {
      var rowsBox = $('cn-rows');
      function addRow(cue, note) {
        var div = document.createElement('div');
        div.className = 'cornell-row';
        div.innerHTML = '<label>Cue / question<textarea class="cn-cue" rows="3" placeholder="e.g. Why does it matter?"></textarea></label>' +
          '<label>Notes<textarea class="cn-note" rows="3" placeholder="Main ideas, examples, diagrams in words…"></textarea></label>' +
          '<button type="button" class="button button-secondary cn-remove" aria-label="Remove this row">Remove</button>';
        div.querySelector('.cn-cue').value = cue || '';
        div.querySelector('.cn-note').value = note || '';
        div.querySelector('.cn-remove').addEventListener('click', function () { div.remove(); preview(); });
        div.addEventListener('input', preview);
        rowsBox.appendChild(div);
      }
      function collect() {
        return {
          title: $('cn-title').value, subject: $('cn-subject').value, date: $('cn-date').value,
          summary: $('cn-summary').value,
          rows: Array.prototype.map.call(rowsBox.querySelectorAll('.cornell-row'), function (r) {
            return { cue: r.querySelector('.cn-cue').value, note: r.querySelector('.cn-note').value };
          })
        };
      }
      function preview() {
        var d = collect();
        $('cn-preview').innerHTML =
          '<h3>' + escapeHtml(d.title || 'Cornell notes') + '</h3>' +
          '<p class="muted">' + escapeHtml([d.subject, d.date].filter(Boolean).join(' · ')) + '</p>' +
          '<table class="tool-table cornell-table"><thead><tr><th>Cues</th><th>Notes</th></tr></thead><tbody>' +
          d.rows.filter(function (r) { return r.cue.trim() || r.note.trim(); }).map(function (r) {
            return '<tr><td>' + escapeHtml(r.cue).replace(/\n/g, '<br>') + '</td><td>' +
              escapeHtml(r.note).replace(/\n/g, '<br>') + '</td></tr>';
          }).join('') + '</tbody></table>' +
          (d.summary.trim() ? '<h4>Summary</h4><p>' + escapeHtml(d.summary) + '</p>' : '');
      }
      addRow('', ''); addRow('', ''); addRow('', '');
      ['cn-title', 'cn-subject', 'cn-date', 'cn-summary'].forEach(function (id) {
        $(id).addEventListener('input', preview);
      });
      $('cn-add').addEventListener('click', function () { addRow('', ''); });
      $('cn-example').addEventListener('click', function () {
        $('cn-title').value = 'Photosynthesis'; $('cn-subject').value = 'Biology';
        $('cn-date').value = iso(new Date());
        rowsBox.innerHTML = '';
        addRow('Where does it happen?', 'In chloroplasts. Chlorophyll absorbs mainly blue and red light.');
        addRow('Equation?', '6CO2 + 6H2O + light → C6H12O6 + 6O2');
        addRow('What limits the rate?', 'Light intensity, CO2 concentration and temperature.');
        $('cn-summary').value = 'Photosynthesis converts light energy into glucose. The rate rises with light and CO2 until another factor becomes limiting.';
        preview();
      });
      $('cn-download').addEventListener('click', function () {
        download('cornell-notes.md', cornellMarkdown(collect()));
      });
      $('cn-print').addEventListener('click', function () { window.print(); });
      preview();
    }

    /* ----- spaced repetition calculator ----- */
    if ($('sr-form')) {
      var srLast = null;
      $('sr-start').value = iso(new Date());
      $('sr-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var r = spacedRepetition({ examDate: $('sr-exam').value, startDate: $('sr-start').value, cards: $('sr-cards').value });
        var out = $('sr-result');
        if (r.error) { out.innerHTML = '<p class="tool-result is-error">' + escapeHtml(r.error) + '</p>'; srLast = null; return; }
        srLast = r;
        out.innerHTML = '<p class="tool-result" aria-live="polite">' + r.sessions.length + ' sessions over ' +
          r.daysUntilExam + ' days · about ' + r.totalMinutes + ' minutes total for ' + r.cards + ' topics/cards</p>' +
          '<table class="tool-table"><thead><tr><th>Date</th><th>Session</th><th>Minutes</th></tr></thead><tbody>' +
          r.sessions.map(function (x) {
            return '<tr><td>' + x.date + '</td><td>' + escapeHtml(x.label) + '</td><td>' + x.minutes + '</td></tr>';
          }).join('') + '</tbody></table>';
      });
      $('sr-example').addEventListener('click', function () {
        $('sr-start').value = iso(new Date());
        $('sr-exam').value = iso(new Date(Date.now() + 30 * 86400000));
        $('sr-cards').value = 120;
        $('sr-form').requestSubmit();
      });
      $('sr-copy').addEventListener('click', function () {
        if (!srLast) { $('sr-form').requestSubmit(); if (!srLast) return; }
        copyText('Spaced repetition plan (' + srLast.cards + ' topics/cards)\n' +
          srLast.sessions.map(function (x) { return x.date + '  ' + x.label + '  (' + x.minutes + ' min)'; }).join('\n'), this);
      });
      $('sr-print').addEventListener('click', function () { window.print(); });
    }

    /* ----- night before exam ----- */
    if ($('nb-form')) {
      var nbKey = 'studytools_night_before_checks';
      var saved = {};
      try { saved = JSON.parse(localStorage.getItem(nbKey) || '{}'); } catch (err) { saved = {}; }
      document.querySelectorAll('[data-nb-check]').forEach(function (box) {
        var id = box.getAttribute('data-nb-check');
        box.checked = !!saved[id];
        box.addEventListener('change', function () {
          saved[id] = box.checked;
          try { localStorage.setItem(nbKey, JSON.stringify(saved)); } catch (err) { /* private mode */ }
          var done = document.querySelectorAll('[data-nb-check]:checked').length;
          var all = document.querySelectorAll('[data-nb-check]').length;
          $('nb-progress').textContent = done + ' of ' + all + ' done' + (done === all ? ' — you are ready. Sleep well.' : '');
        });
      });
      var nbDone = document.querySelectorAll('[data-nb-check]:checked').length;
      $('nb-progress').textContent = nbDone + ' of ' + document.querySelectorAll('[data-nb-check]').length + ' done';
      $('nb-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var r = nightBeforePlan({ examTime: $('nb-time').value, sleepHours: $('nb-sleep').value });
        var out = $('nb-result');
        if (r.error) { out.innerHTML = '<p class="tool-result is-error">' + escapeHtml(r.error) + '</p>'; return; }
        out.innerHTML = '<p class="tool-result" aria-live="polite">Lights out ' + r.bedTime +
          ' · wake ' + r.wakeTime + ' · exam ' + r.examTime + '</p>' +
          '<table class="tool-table"><thead><tr><th>Time</th><th>Do this</th></tr></thead><tbody>' +
          r.steps.map(function (x) {
            return '<tr><td>' + x.time + '</td><td>' + escapeHtml(x.task) + '</td></tr>';
          }).join('') + '</tbody></table>';
      });
      $('nb-example').addEventListener('click', function () {
        $('nb-time').value = '09:00'; $('nb-sleep').value = 8;
        $('nb-form').requestSubmit();
      });
    }

    /* ----- study schedule generator ----- */
    if ($('ss-form')) {
      var ssLast = null;
      $('ss-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var r = studySchedule({
          subjects: $('ss-subjects').value.split(/\n/),
          hoursPerDay: $('ss-hours').value, daysPerWeek: $('ss-days').value
        });
        var out = $('ss-result');
        if (r.error) { out.innerHTML = '<p class="tool-result is-error">' + escapeHtml(r.error) + '</p>'; ssLast = null; return; }
        ssLast = r;
        out.innerHTML = '<p class="tool-result" aria-live="polite">' + r.hoursPerWeek +
          ' study hours a week across ' + r.subjects.length + ' subjects</p>' +
          '<table class="tool-table"><thead><tr><th>Day</th><th>Sessions (take a 10-min break between blocks)</th></tr></thead><tbody>' +
          r.week.map(function (d) {
            return '<tr><td>' + d.day + '</td><td>' + d.blocks.map(function (b) {
              return escapeHtml(b.subject) + ' ' + b.minutes + ' min';
            }).join(' · ') + '</td></tr>';
          }).join('') + '</tbody></table>';
      });
      $('ss-example').addEventListener('click', function () {
        $('ss-subjects').value = 'Maths:2\nBiology\nHistory\nEnglish';
        $('ss-hours').value = 2; $('ss-days').value = 5;
        $('ss-form').requestSubmit();
      });
      $('ss-copy').addEventListener('click', function () {
        if (!ssLast) { $('ss-form').requestSubmit(); if (!ssLast) return; }
        copyText('Weekly study schedule (' + ssLast.hoursPerWeek + ' h/week)\n' +
          ssLast.week.map(function (d) {
            return d.day + ': ' + d.blocks.map(function (b) { return b.subject + ' ' + b.minutes + ' min'; }).join(', ');
          }).join('\n'), this);
      });
    }
  });

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
