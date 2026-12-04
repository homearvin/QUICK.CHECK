/* The Results list (results.html, Arvin 11 Nov 2026): checked tests grouped by class.
 *
 * - Find: shows the tests whose name or class has every typed word; a class with none hides.
 * - Show a class: one class, or all of them.
 * - Sort: newest first (as the page comes), the lowest class average first, or A to Z;
 *   inside each class, so the classes stay where the teacher expects them.
 * - "No test matches" when nothing is left. Nothing is sent anywhere; it only shows and hides.
 * - Coming back from a test puts the teacher where she was: the three choices are kept for
 *   this browser session and used again when the page opens (Arvin, 3 Dec 2026 — she would
 *   search "periodical", open one test, come back, and have to type it all again).
 */
(function () {
  'use strict';

  var find = document.getElementById('resFind');
  var only = document.getElementById('resClass');
  var sort = document.getElementById('resSort');
  var none = document.getElementById('resNone');
  var groups = Array.prototype.slice.call(document.querySelectorAll('.qc-rgroup'));
  if (!find || !only || !sort || !groups.length) return;

  // This browser, this session only. It never leaves the machine and nothing depends on it:
  // a private window, or storage turned off, simply means the page opens unfiltered.
  var KEPT = 'quickcheck.results.list';

  function keep() {
    try {
      sessionStorage.setItem(KEPT, JSON.stringify(
        {find: find.value, only: only.value, sort: sort.value}));
    } catch (e) { /* nothing to keep it in */ }
  }

  function useWhatWasKept() {
    var was = null;
    try { was = JSON.parse(sessionStorage.getItem(KEPT) || 'null'); } catch (e) { return; }
    if (!was) return;
    find.value = was.find || '';
    // A class she has since deleted, or a sort this page does not have, is simply skipped.
    var still = Array.prototype.some.call(only.options, function (o) { return o.value === was.only; });
    if (was.only && still) only.value = was.only;
    if (was.sort && ORDER[was.sort]) sort.value = was.sort;
  }

  var ORDER = {
    new: function (a, b) { return b.dataset.saved.localeCompare(a.dataset.saved); },
    low: function (a, b) { return parseFloat(a.dataset.mps) - parseFloat(b.dataset.mps); },
    name: function (a, b) { return a.dataset.name.localeCompare(b.dataset.name); }
  };

  function apply() {
    var words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    groups.forEach(function (group) {
      var list = group.querySelector('.qc-list');
      var rows = Array.prototype.slice.call(list.children).sort(ORDER[sort.value] || ORDER.new);
      rows.forEach(function (row) { list.appendChild(row); });
      var classOk = !only.value || group.dataset.class === only.value;
      var visible = 0;
      rows.forEach(function (row) {
        var ok = classOk && words.every(function (w) { return row.dataset.find.indexOf(w) !== -1; });
        row.hidden = !ok;
        if (ok) visible++;
      });
      group.hidden = visible === 0;
      shown += visible;
    });
    if (none) none.hidden = shown !== 0;
  }

  function applyAndKeep() { apply(); keep(); }

  find.addEventListener('input', applyAndKeep);
  only.addEventListener('change', applyAndKeep);
  sort.addEventListener('change', applyAndKeep);

  useWhatWasKept();
  apply();
  // Coming Back, the browser may hand the page back whole, with the boxes already filled
  // but the rows as they were when she left. Show what the boxes say.
  window.addEventListener('pageshow', apply);
})();
