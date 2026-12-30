// Reusable newsletter sign-up, same contract as the homepage form:
// POST /api/subscribe { email, website (honeypot), source } with double
// opt-in handled server-side. Any form with data-newsletter-form is wired;
// the message element is the form's [data-newsletter-msg] sibling target or
// the element named by data-msg-target.
(function () {
  'use strict';

  function wire(form) {
    if (form.dataset.nlWired) return;
    form.dataset.nlWired = '1';
    var email = form.querySelector('input[type="email"]');
    var honeypot = form.querySelector('input[name="website"]');
    var message = form.parentNode.querySelector('[data-newsletter-msg]');
    if (!email) return;

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var value = email.value.trim();
      function say(text, ok) {
        if (!message) return;
        message.className = 'nl-msg ' + (ok ? 'ok' : 'bad');
        message.textContent = text;
      }
      if (!value || value.indexOf('@') < 1) {
        say('Please enter a valid email address.', false);
        return;
      }
      var button = form.querySelector('button[type="submit"], button');
      if (button) button.disabled = true;
      say('Adding you...', true);
      fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: value,
          website: honeypot ? honeypot.value : '',
          source: form.getAttribute('data-source') || location.pathname
        })
      }).then(function (response) {
        return response.json().then(function (data) { return { ok: response.ok, data: data }; });
      }).then(function (result) {
        if (button) button.disabled = false;
        if (result.ok && result.data.ok) {
          say(result.data.message || 'Check your inbox to confirm.', true);
          form.reset();
          if (window.StudyToolsAnalytics) {
            window.StudyToolsAnalytics.newsletterSubscribe(form.getAttribute('data-source') || '');
          }
        } else {
          say((result.data && result.data.error) || 'Something went wrong. Try again in a moment.', false);
        }
      }).catch(function () {
        if (button) button.disabled = false;
        say('Connection problem. Try again in a moment.', false);
      });
    });
  }

  function start() {
    document.querySelectorAll('form[data-newsletter-form]').forEach(wire);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
