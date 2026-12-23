/* Ask about me: a small chat about Grace. Needs ask.css and the markup in snippet.html. */
(() => {
  'use strict';

  const EMAIL = 'goudreaugrace@gmail.com';
  const MAX_CHARS = 500;
  const MAX_MESSAGES = 11; // sent per request, newest question included; the API accepts up to 12
  const STARTERS = [
    'What does Grace do in her free time?',
    'What is she proudest of?',
    'How does she work with AI?',
    'What was her role on Precision Costing?',
    'What is she looking for next?',
  ];

  // Questions the facts can answer. The assistant picks from these by number, in this order.
  // prompt.md holds the same list; build.py stops if they differ.
  const FOLLOW_UPS = [
    'What does Grace do in her free time?',
    'What is she proudest of?',
    'How does she work with AI?',
    'What was her role on Precision Costing?',
    'What is she looking for next?',
    'What was her Croatia sailing trip like?',
    'How did Scoping Pro cut planning time?',
    'How does she think about UX and AI?',
    'What did her team do on ATLAS in three weeks?',
    'What is her background?',
    'How does she design for trust?',
    'What kind of projects does she take on?',
  ];

  /* transport:start (build.py swaps this block in prototype.html) */
  // The one setting to change after deploying the api/ folder. Until then the section stays hidden.
  const ENDPOINT = 'https://YOUR-PROJECT.vercel.app/api/ask';

  const transport = {
    ready: !ENDPOINT.includes('YOUR-PROJECT'),
    available: Promise.resolve(true),
    // Resolves with the whole answer. Calls onText with the whole answer so far.
    async send(messages, { onText, signal }) {
      const request = new AbortController();
      signal.addEventListener('abort', () => request.abort());
      const timer = setTimeout(() => request.abort(), 45000);
      try {
        const response = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages }),
          signal: request.signal,
        });
        if (!response.ok) throw { code: response.status === 429 ? 'rate_limited' : 'failed' };
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let text = '';
        for (;;) {
          const { done, value } = await reader.read();
          text += decoder.decode(value, { stream: !done });
          if (done) return text;
          onText(text);
        }
      } finally {
        clearTimeout(timer);
      }
    },
  };
  /* transport:end */

  const ERRORS = {
    rate_limited: `That is a lot of questions in a short time. Please wait a few minutes and try again, or write to ${EMAIL}.`,
    not_granted: `This preview needs your permission to ask Claude. Try again to allow it, or write to ${EMAIL}.`,
    failed: `Something went wrong and the answer didn’t come through. Try again, or write to ${EMAIL}.`,
  };

  const root = document.getElementById('ask-grace');
  if (!root || transport.ready === false) return;
  for (const part of document.querySelectorAll('[data-ask]')) part.hidden = false;

  let history = [];
  const answered = new Map(); // question -> its turn in the conversation
  const phone = window.matchMedia('(max-width: 760px)');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let running = null; // AbortController of the question in progress

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  }

  // The email is text that copies on click. It never opens the visitor's mail app.
  function emailCopy() {
    const button = el('button', { type: 'button', className: 'ag-copy', textContent: EMAIL, title: 'Copy email' });
    button.addEventListener('click', async () => {
      let done = 'Copied';
      try {
        await navigator.clipboard.writeText(EMAIL);
      } catch {
        getSelection().selectAllChildren(button); // no clipboard access, so select it for them
        done = 'Selected';
      }
      button.dataset.done = done;
      live.textContent = `Email ${done.toLowerCase()}`;
      setTimeout(() => delete button.dataset.done, 1600);
    });
    return button;
  }

  // Answers only ever become text nodes, plus links to Grace's site, LinkedIn and email.
  const LINKS = /https:\/\/gracegoudreau\.com\/[\w\-./#]*|https:\/\/www\.linkedin\.com\/in\/gracegoudreau\/(?![\w\-/?#%])|goudreaugrace@gmail\.com/g;
  function showText(node, text) {
    const parts = [];
    let from = 0;
    for (const match of text.matchAll(LINKS)) {
      const found = match[0].replace(/\.+$/, '');
      parts.push(text.slice(from, match.index));
      if (found === EMAIL) {
        parts.push(emailCopy());
      } else {
        // A new tab keeps the conversation open.
        parts.push(el('a', { href: found, target: '_blank', rel: 'noopener' },
          found.replace(/^https:\/\/(www\.)?/, ''),
          el('span', { className: 'ag-sr', textContent: ' (opens in a new tab)' })));
      }
      from = match.index + found.length;
    }
    parts.push(text.slice(from));
    node.replaceChildren(...parts);
  }

  // House style, in case the model slips.
  // Every answer ends in a marker: [[more:1,6]] when complete, [[email:1,6]] at a gap, [[next:1,6]] when declined. Visitors never see that marker, even half-streamed.
  const tidy = (text) => text.replace(/\s*\[\[?[^\]]*\]{0,2}\s*$/, '').replace(/\s*—\s*/g, ', ').replace(/\*\*/g, '').trim();

  // What to offer under an answer: questions not asked yet.
  function nextSteps(raw, question) {
    const marker = raw.match(/\[\[(email|next|more):([\d,\s]*)\]\]\s*$/);
    const kind = marker?.[1] ?? (/\bdon[’']t know\b/i.test(raw) ? 'email' : 'more');
    const used = new Set([question, ...history.filter((m) => m.role === 'user').map((m) => m.content)]);
    const picked = (marker?.[2] ?? '').split(',').map((n) => FOLLOW_UPS[Number(n) - 1]);
    const questions = [...new Set([...picked, ...FOLLOW_UPS])].filter((q) => q && !used.has(q)).slice(0, 2);
    const box = el('div', { className: `ag-next ag-next-${kind}` });
    if (questions.length) {
      const label = { email: 'Or ask one of these', next: 'Try one of these', more: 'Keep going' }[kind];
      const list = el('div', { className: 'ag-suggest' }, el('p', { className: 'ag-next-label', textContent: label }));
      box.append(list);
      for (const q of questions) {
        const chip = el('button', { type: 'button', className: 'ag-chip', textContent: q });
        chip.addEventListener('click', () => ask(q, true));
        list.append(chip);
      }
    }
    return box;
  }

  const newChat = el('button', { type: 'button', className: 'ag-text-button', textContent: 'New chat', hidden: true });
  const closeSide = el('button', { type: 'button', className: 'ag-text-button', textContent: 'Close questions' });
  const openSide = el('button', { type: 'button', className: 'ag-text-button', textContent: 'Show questions', hidden: true });
  const heading = el('div', {}, ...root.querySelectorAll(':scope > .ag-title, :scope > .ag-note'));
  const notice = el('p', { className: 'ag-notice', hidden: true });
  const empty = el('p', { className: 'ag-empty', textContent: 'Pick a question, or type your own.' });
  const log = el('div', { className: 'ag-log', role: 'group', 'aria-label': 'Conversation', tabIndex: 0 }, empty);
  const chips = el('ul', { className: 'ag-chips', 'aria-label': 'Questions to start with' },
    ...STARTERS.map((question) => {
      const chip = el('button', { type: 'button', className: 'ag-chip', textContent: question });
      chip.addEventListener('click', () => {
        const earlier = answered.get(question);
        if (earlier) revisit(earlier);
        else ask(question, true);
      });
      return el('li', {}, chip);
    }));
  const input = el('textarea', { id: 'ag-input', className: 'ag-input', rows: 1, maxLength: MAX_CHARS, placeholder: 'Ask a question', enterKeyHint: 'send', autocomplete: 'off' });
  const send = el('button', { type: 'submit', className: 'ag-send', textContent: 'Send' });
  const form = el('form', { className: 'ag-form' },
    el('label', { htmlFor: 'ag-input', className: 'ag-sr', textContent: 'Your question about Grace' }), input, send);
  // Filled only when an answer is finished or has failed, never while it streams.
  const live = el('div', { className: 'ag-sr', 'aria-live': 'polite', 'aria-atomic': 'true' });

  const side = el('div', { className: 'ag-side' }, heading, chips, closeSide);
  const main = el('div', { className: 'ag-main' },
    el('div', { className: 'ag-bar' }, openSide, newChat), notice, log, form, live);
  root.replaceChildren(side, main);

  // Closing the questions lets the chat fill the screen; showing them puts it back in the page.
  let madeInert = [];
  // The change of size is animated where the browser can, and instant where it can't.
  // Resolves once the new size is in place.
  async function setFull(on, focusInput = true) {
    if (on === root.classList.contains('ag-full')) return;
    if (document.startViewTransition && !calm.matches) await document.startViewTransition(() => applyFull(on, focusInput)).updateCallbackDone;
    else applyFull(on, focusInput);
  }
  function applyFull(on, focusInput) {
    root.classList.toggle('ag-full', on);
    document.documentElement.classList.toggle('ag-lock', on);
    side.hidden = on;
    openSide.hidden = !on;
    if (on) {
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-label', 'Ask about Grace, full screen');
      for (let node = root; node !== document.body; node = node.parentElement) {
        for (const other of node.parentElement.children) {
          if (other !== node && !other.inert) { other.inert = true; madeInert.push(other); }
        }
      }
      if (focusInput) input.focus();
    } else {
      for (const name of ['role', 'aria-modal', 'aria-label']) root.removeAttribute(name);
      for (const other of madeInert) other.inert = false;
      madeInert = [];
      closeSide.focus({ preventScroll: true });
      root.scrollIntoView({ block: 'nearest' });
    }
    log.scrollTop = log.scrollHeight;
  }
  closeSide.addEventListener('click', () => setFull(true));
  openSide.addEventListener('click', () => setFull(false));
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && root.classList.contains('ag-full')) setFull(false);
  });

  // Picking a question that was already answered goes back to that answer.
  async function revisit(turn) {
    if (phone.matches) await setFull(true, false);
    log.scrollTo({ top: turn.offsetTop - log.offsetTop, behavior: calm.matches ? 'auto' : 'smooth' });
    turn.querySelector('.ag-q').focus({ preventScroll: true });
  }

  function setAnswered(question, turn) {
    answered.set(question, turn);
    for (const chip of chips.querySelectorAll('.ag-chip')) {
      if (chip.textContent === question) {
        chip.classList.add('ag-done');
        chip.setAttribute('aria-label', `${question} Answered. Go to the answer.`);
      }
    }
    closeSide.textContent = phone.matches ? 'Back to chat' : 'Close questions';
  }

  function setRunning(controller) {
    running = controller;
    send.textContent = controller ? 'Stop' : 'Send';
    for (const button of root.querySelectorAll('.ag-chip')) button.setAttribute('aria-disabled', String(Boolean(controller)));
  }

  async function ask(question, moveFocus) {
    question = question.trim();
    if (!question || running) return;
    const controller = new AbortController();
    setRunning(controller);
    live.textContent = '';
    const opened = phone.matches ? setFull(true, false) : null; // small screens go straight to a full-screen chat
    for (const old of log.querySelectorAll('.ag-suggest')) old.remove(); // suggestions belong to the latest answer only
    empty.remove();
    newChat.hidden = false;

    const asked = el('p', { className: 'ag-q', tabIndex: -1, textContent: question });
    const answer = el('p', { className: 'ag-a ag-wait', textContent: 'Thinking…' });
    const turn = el('div', { className: 'ag-turn' }, asked, answer);
    log.append(turn);
    if (opened) opened.then(() => { asked.focus({ preventScroll: true }); log.scrollTop = log.scrollHeight; });
    else if (moveFocus) asked.focus({ preventScroll: true });
    log.scrollTop = log.scrollHeight;


    const show = (text) => {
      const following = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
      answer.classList.remove('ag-wait');
      showText(answer, text);
      if (following) log.scrollTop = log.scrollHeight;
    };
    const messages = [...history, { role: 'user', content: question }].slice(-MAX_MESSAGES);
    try {
      const raw = (await transport.send(messages, {
        signal: controller.signal,
        onText(text) {
          if (running === controller && text.trim()) show(tidy(text));
        },
      })).trim();
      const reply = tidy(raw);
      if (running !== controller) return; // a new chat was started
      if (!reply) throw { code: 'failed' };
      show(reply);
      live.textContent = reply;
      const steps = nextSteps(raw, question);
      turn.append(steps);
      log.scrollTop = log.scrollHeight;
      setAnswered(question, turn);
      history.push({ role: 'user', content: question }, { role: 'assistant', content: raw });
    } catch (error) {
      if (running !== controller) return;
      if (controller.stopped) {
        const partial = answer.classList.contains('ag-wait') ? '' : answer.textContent;
        if (partial) {
          history.push({ role: 'user', content: question }, { role: 'assistant', content: partial });
          turn.append(el('p', { className: 'ag-next-label', textContent: 'Stopped' }));
        } else {
          turn.remove();
          if (!input.value) input.value = question; // nothing came back yet, so hand the question back to edit
          if (!log.children.length) { log.append(empty); newChat.hidden = true; }
        }
        live.textContent = 'Stopped.';
        setRunning(null);
        input.focus();
        return;
      }
      const message = ERRORS[error?.code] ?? ERRORS.failed;
      show(message);
      live.textContent = message;
      const retry = el('button', { type: 'button', className: 'ag-text-button', textContent: 'Try again' });
      retry.addEventListener('click', () => {
        if (running) return;
        turn.remove();
        ask(question, true);
      });
      turn.append(retry);
      log.scrollTop = log.scrollHeight;
    }
    setRunning(null);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (running) return;
    if (!input.value.trim()) return input.focus();
    const question = input.value;
    input.value = '';
    ask(question, false);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  send.addEventListener('click', (event) => {
    if (!running) return;
    event.preventDefault();
    running.stopped = true;
    running.abort();
  });
  newChat.addEventListener('click', () => {
    const previous = running;
    setRunning(null);
    previous?.abort();
    history = [];
    log.replaceChildren(empty);
    answered.clear();
    for (const chip of chips.querySelectorAll('.ag-done')) {
      chip.classList.remove('ag-done');
      chip.removeAttribute('aria-label');
    }
    closeSide.textContent = 'Close questions';
    live.textContent = '';
    input.value = '';
    newChat.hidden = true;
    input.focus();
  });

  transport.available.then((yes) => {
    if (yes) return;
    setRunning(null);
    showText(notice, `Live answers aren’t available in this view. You can write to ${EMAIL} instead.`);
    notice.hidden = false;
    log.replaceChildren();
    for (const part of [chips, form, newChat, closeSide]) part.hidden = true;
  });
})();
