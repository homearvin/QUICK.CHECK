/* The College roster can take a pasted column or individual names. */
(function () {
  'use strict';

  const roster = document.getElementById('college-roster');
  const form = roster.closest('form');
  const modes = roster.querySelector('[data-roster-modes]');
  const paste = document.getElementById('college-students');
  const one = document.getElementById('college-student-one');
  const review = roster.querySelector('[data-review-names]');
  const list = roster.querySelector('[data-roster-list]');
  const status = roster.querySelector('[data-roster-status]');
  const template = roster.querySelector('[data-student-row]');
  const buttons = [...modes.querySelectorAll('[data-roster-mode]')];

  function names() {
    return [...list.querySelectorAll('[data-student-name]')];
  }

  function announce() {
    const rows = names();
    rows.forEach((input, index) => {
      input.setAttribute('aria-label', 'Student ' + (index + 1));
      input.closest('li').querySelector('[data-remove-name]')
        .setAttribute('aria-label', 'Remove student ' + (index + 1));
    });
    const filled = rows.filter(input => input.value.trim()).length;
    status.textContent = filled + (filled === 1 ? ' student' : ' students');
  }

  function append(name) {
    const row = template.content.cloneNode(true);
    const input = row.querySelector('[data-student-name]');
    input.value = name;
    list.append(row);
    return input;
  }

  function reviewPaste(moveFocus) {
    const pasted = paste.value.split(/\r\n|\n|\r/).map(name => name.trim()).filter(Boolean);
    const first = pasted.map(append)[0];
    if (!first) return;
    paste.value = '';
    announce();
    if (moveFocus) first.focus();
  }

  function addOne() {
    if (one.value.trim()) {
      append(one.value.trim());
      one.value = '';
      announce();
    }
  }

  function choose(button) {
    buttons.forEach(choice => {
      const active = choice === button;
      choice.setAttribute('aria-pressed', String(active));
      document.getElementById(choice.getAttribute('aria-controls')).hidden = !active;
    });
    (button.dataset.rosterMode === 'paste' ? paste : one).focus();
  }

  buttons.forEach(button => button.addEventListener('click', () => choose(button)));
  review.addEventListener('click', () => reviewPaste(true));
  roster.querySelector('[data-add-name]').addEventListener('click', () => { addOne(); one.focus(); });
  one.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addOne();
    }
  });
  list.addEventListener('input', announce);
  list.addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-name]');
    if (!remove) return;
    const row = remove.closest('li');
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    announce();
    (next ? next.querySelector('[data-student-name]') : buttons.find(button =>
      button.getAttribute('aria-pressed') === 'true')).focus();
  });

  form.addEventListener('submit', event => {
    reviewPaste(false);
    addOne();
    const students = names().map(input => input.value.trim()).filter(Boolean);
    if (!students.length) {
      event.preventDefault();
      choose(buttons[0]);
      status.textContent = 'Add at least one student.';
      return;
    }
    paste.value = students.join('\n');
  });

  paste.required = false;
  modes.hidden = false;
  review.hidden = false;
  reviewPaste(false);
  announce();
}());
