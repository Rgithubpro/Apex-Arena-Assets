// ---------------------------------------------------------------------------
// Admin panel core: layout, grouped navigation, shared helpers and a small registry that sections plug into.
//
// The built-in sections live in js/admin/admin-sections.js. A new feature (for example the player datastore) is one more
// file that does the same thing, without touching this one:
//
//   (window.AdminSections = window.AdminSections || []).push((P) => {
//       P.registerGroup({ id: 'gamedata', label: 'Game data', order: 40 });
//       P.register({ id: 'datastore', group: 'gamedata', label: 'Player data', perm: 'view_gamedata',
//                    render: async (view, ctx) => { view.append(P.el('p', { text: 'Hello' })); } });
//       P.addProfileCard({ id: 'gamedata', perm: 'view_gamedata', render: async (card, user) => { ... } });
//   });
//
// Load order does not matter: files that load before this one wait in the AdminSections list.
// Add the new file to manifest.config.json as a "script" and run generate-manifest.js.
// ---------------------------------------------------------------------------
(() => {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const el = (tag, props = {}, ...kids) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (v === false || v == null) continue;
            if (k === 'class') n.className = v;
            else if (k === 'text') n.textContent = v;
            else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
            else n.setAttribute(k, v === true ? '' : v);
        }
        n.append(...kids.filter((k) => k !== false && k != null));
        return n;
    };
    const when = (sec) => (sec ? new Date(sec * 1000).toLocaleString() : '-');
    const store = {
        get(key) { try { return localStorage.getItem(key); } catch { return null; } },
        set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
    };

    // ------------------------------------------------------------------ durations
    const UNIT = { minutes: 1, hours: 60, days: 1440, weeks: 10080 };
    const MAX_MINUTES = 525600; // 1 year, the longest the server accepts for a time-out
    const TIMEOUTS = [[5, '5 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [360, '6 hours'], [720, '12 hours'], [1440, '1 day'], [4320, '3 days'], [10080, '7 days'], [43200, '30 days'], [525600, '1 year']];
    const NETWORK = [[60, '1 hour'], [360, '6 hours'], [1440, '1 day'], [4320, '3 days'], [10080, '7 days'], [43200, '30 days']];
    const LIMITS = NETWORK;

    const fmtMinutes = (minutes) => {
        const parts = [];
        let left = Math.round(minutes);
        for (const [size, name] of [[1440, 'day'], [60, 'hour'], [1, 'minute']]) {
            const n = Math.floor(left / size);
            if (n) { parts.push(`${n} ${name}${n > 1 ? 's' : ''}`); left -= n * size; }
            if (parts.length === 2) break;
        }
        return parts.join(' ') || '0 minutes';
    };

    /**
     * A "how long" input: a list of ready-made lengths plus "Custom…" where you type an amount and pick a unit.
     * `value()` gives minutes (a number), or '' for permanent / no limit; `error()` gives the reason it cannot be used, or null.
     *   presets    [[minutes, label], ...]      permanent  label of the "no end" choice, or null for none
     *   max        longest allowed in minutes (0 = no limit)       units  which units Custom offers
     *   def        starting value in minutes ('' = permanent)      ends   show the end date under the field
     */
    function durationField({ presets = TIMEOUTS, permanent = null, max = 0, units = ['minutes', 'hours', 'days', 'weeks'], def = null, ends = true } = {}) {
        const list = presets.filter(([m]) => !max || m <= max);
        const select = el('select');
        if (permanent) select.append(el('option', { value: '', text: permanent }));
        for (const [m, label] of list) select.append(el('option', { value: String(m), text: label }));
        select.append(el('option', { value: 'custom', text: 'Custom…' }));
        const num = el('input', { type: 'number', min: '0', step: 'any', inputmode: 'decimal', placeholder: 'Amount' });
        const unit = el('select', {}, ...units.map((u) => el('option', { value: u, text: u })));
        unit.value = units.includes('hours') ? 'hours' : units[0];
        const custom = el('div', { class: 'adm-row' }, num, unit);
        const info = el('div', { class: 'adm-hint' });

        const read = () => {
            if (select.value !== 'custom') return select.value === '' ? '' : Number(select.value);
            const n = Number(num.value);
            if (!num.value.trim() || !Number.isFinite(n) || n <= 0) return NaN;
            return Math.max(1, Math.round(n * UNIT[unit.value]));
        };
        const error = () => {
            const v = read();
            if (Number.isNaN(v)) return 'Enter how long, as a number above 0';
            if (v === '') return null;
            if (v > MAX_MINUTES) return permanent ? 'The longest is 1 year. Choose the permanent option for longer.' : 'The longest is 1 year.';
            if (max && v > max) return `Your role can give at most ${fmtMinutes(max)}`;
            return null;
        };
        const refresh = () => {
            const isCustom = select.value === 'custom';
            custom.style.display = isCustom ? '' : 'none';
            const v = read();
            const err = error();
            let msg = '';
            let bad = false;
            if (isCustom && num.value) {
                if (err) { msg = err; bad = true; } else msg = fmtMinutes(v) + (ends ? ` · ends ${when(Date.now() / 1000 + v * 60)}` : '');
            } else if (!isCustom && ends && v !== '') msg = `Ends ${when(Date.now() / 1000 + v * 60)}`;
            info.textContent = msg;
            info.classList.toggle('bad', bad);
        };
        select.addEventListener('change', refresh);
        num.addEventListener('input', refresh);
        unit.addEventListener('change', refresh);

        if (def !== null && def !== undefined) {
            if ([...select.options].some((o) => o.value === String(def))) select.value = String(def);
            else if (def !== '') {
                select.value = 'custom';
                const best = units.filter((u) => def % UNIT[u] === 0).sort((a, b) => UNIT[b] - UNIT[a])[0] ?? units[0];
                unit.value = best;
                num.value = String(def / UNIT[best]);
            }
        }
        refresh();
        return { node: el('div', { class: 'adm-duration' }, select, custom, info), value: read, error };
    }

    // ------------------------------------------------------------------ registry
    const groups = new Map();
    const sections = new Map();
    const profileCardDefs = [];
    const overviewCardDefs = [];
    const byOrder = (a, b) => (a.order ?? 50) - (b.order ?? 50);

    let me = null;
    let ready = false;
    let current = null;
    let navToken = 0;
    let leave = [];
    let filterText = '';
    let openGroups = null;
    let booting = false;

    const has = (perm) => !!me?.permissions?.includes(perm);
    const visible = () => [...sections.values()].filter((s) => !s.hidden && (!s.perm || has(s.perm)));

    function addTo(list, def) {
        const i = list.findIndex((d) => d.id === def.id);
        if (i >= 0) list[i] = def;
        else list.push(def);
    }

    async function api(method, path, body, query) {
        try {
            return await window.Auth.api(method, path, { body, query });
        } catch (e) {
            if (e?.code === '2fa_required' && !booting) boot(); // the authenticator step ran out: ask again
            throw e;
        }
    }

    // ------------------------------------------------------------------ small UI helpers
    function say(text, ok = false) {
        const box = $('admin-toasts');
        if (!box) return;
        const t = el('div', { class: `adm-toast${ok ? ' ok' : ''}`, text });
        box.append(t);
        while (box.children.length > 4) box.firstChild.remove();
        setTimeout(() => t.remove(), ok ? 3000 : 7000);
    }

    /** Runs an action: a green note when it worked, a red one with the reason when not. Then `after()`. */
    async function run(label, fn, after) {
        try {
            await fn();
            say(`${label}: done`, true);
        } catch (e) {
            say(e.message || e.code || 'Something went wrong');
            return false;
        }
        if (after) { try { await after(); } catch (e) { say(e.message || 'Could not refresh'); } }
        return true;
    }

    /**
     * A table with a filter box and pages once it gets long (so a list of thousands stays usable).
     * rows: [{ cells: [text | Node, ...], id?, text? }]   onRow(id) makes rows clickable.
     */
    function table(heads, rows, onRow, { page = 25, search, empty = 'Nothing here.' } = {}) {
        if (!rows.length) return el('p', { class: 'adm-muted', text: empty });
        const showSearch = search ?? rows.length > 10;
        const haystack = rows.map((r) => (r.text ?? r.cells.map((c) => (c instanceof Node ? c.textContent : String(c ?? ''))).join(' ')).toLowerCase());
        let pageNo = 0;
        let query = '';
        const tbody = el('tbody');
        const info = el('span', { class: 'adm-muted' });
        const prev = el('button', { text: '‹', 'aria-label': 'Previous page', onclick: () => { pageNo--; draw(); } });
        const next = el('button', { text: '›', 'aria-label': 'Next page', onclick: () => { pageNo++; draw(); } });
        const pager = el('div', { class: 'adm-pager' }, prev, info, next);
        const rowEl = ({ cells, id }) => el('tr', onRow && id ? { class: 'click', onclick: () => onRow(id) } : {}, ...cells.map((c) => (c instanceof Node ? el('td', {}, c) : el('td', { text: String(c ?? '-') }))));
        function draw() {
            const idx = rows.map((_, i) => i).filter((i) => !query || haystack[i].includes(query));
            const pages = Math.max(1, Math.ceil(idx.length / page));
            pageNo = Math.max(0, Math.min(pageNo, pages - 1));
            tbody.replaceChildren(...idx.slice(pageNo * page, (pageNo + 1) * page).map((i) => rowEl(rows[i])));
            info.textContent = idx.length ? `${pageNo * page + 1}-${Math.min(idx.length, (pageNo + 1) * page)} of ${idx.length}` : 'No matches';
            prev.disabled = pageNo === 0;
            next.disabled = pageNo >= pages - 1;
        }
        draw();
        const filter = showSearch ? el('input', { class: 'adm-filter', placeholder: 'Filter this list…', oninput: (e) => { query = e.target.value.trim().toLowerCase(); pageNo = 0; draw(); } }) : null;
        return el('div', { class: 'adm-table-wrap' }, filter,
            el('div', { class: 'adm-scroll' }, el('table', { class: 'adm-table' }, el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { text: h })))), tbody)),
            rows.length > page ? pager : null);
    }

    /**
     * A small form dialog. fields: { name, label, type, long, options: [[value, text]], duration: {...durationField options},
     * value, placeholder, hint, required }. Resolves with the values, or null when cancelled.
     */
    function ask(title, fields, ok = 'Confirm', danger = false) {
        return new Promise((resolve) => {
            const getters = {};
            const card = el('div', { class: 'adm-card', role: 'dialog', 'aria-label': title }, el('h3', { text: title }));
            for (const f of fields) {
                let input;
                if (f.duration) {
                    const d = durationField(f.duration);
                    input = d.node;
                    getters[f.name] = { get: d.value, check: d.error, focus: () => input.querySelector('select')?.focus() };
                } else {
                    input = f.options ? el('select', {}, ...f.options.map(([v, text]) => el('option', { value: v, text }))) : f.long ? el('textarea', { rows: '2' }) : el('input', { type: f.type || 'text' });
                    if (f.value !== undefined) input.value = f.value;
                    if (f.placeholder) input.placeholder = f.placeholder;
                    getters[f.name] = { get: () => input.value, check: () => (f.required && !input.value.trim() ? `${f.label} is required` : null), focus: () => input.focus() };
                }
                card.append(el('label', { text: f.label }), input);
                if (f.hint) card.append(el('div', { class: 'adm-hint', text: f.hint }));
            }
            const problem = el('p', { class: 'adm-msg' });
            const back = el('div', { class: 'adm-dialog', tabindex: '-1' }, card);
            const close = (v) => { back.remove(); resolve(v); };
            const submit = () => {
                problem.textContent = '';
                for (const g of Object.values(getters)) {
                    const err = g.check();
                    if (err) { problem.textContent = err; g.focus(); return; }
                }
                close(Object.fromEntries(Object.entries(getters).map(([k, g]) => [k, g.get()])));
            };
            card.append(problem, el('div', { class: 'adm-row' },
                el('button', { text: 'Cancel', onclick: () => close(null) }),
                el('button', { class: danger ? 'danger' : 'primary', text: ok, onclick: submit })));
            back.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') close(null);
                else if (e.key === 'Enter' && e.target.tagName === 'INPUT') submit();
            });
            back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
            $('admin-screen').append(back);
            Object.values(getters)[0]?.focus();
        });
    }

    /** Fills a list of plugin cards (profile cards, overview cards): each gets an empty card and fills it itself. */
    function mountCards(defs, host, ...args) {
        for (const def of [...defs].sort(byOrder)) {
            if (def.perm && !has(def.perm)) continue;
            const card = el('div', { class: 'adm-card', 'data-card': def.id });
            const loading = el('p', { class: 'adm-muted', text: 'Loading…' });
            card.append(loading);
            host.append(card);
            Promise.resolve()
                .then(() => def.render(card, ...args))
                .catch((e) => card.append(el('p', { class: 'adm-msg', text: e.message || 'Could not load this' })))
                .finally(() => loading.remove());
        }
    }

    // ------------------------------------------------------------------ navigation
    const loadOpen = () => {
        try { const v = JSON.parse(store.get('adm.open') || 'null'); return Array.isArray(v) ? new Set(v) : null; } catch { return null; }
    };

    function drawNav() {
        const list = $('admin-nav-list');
        if (!list) return;
        const items = visible();
        const active = sections.get(current);
        const activeId = active?.hidden ? active.parent : current;
        const activeGroup = sections.get(activeId)?.group ?? null;
        const q = filterText.trim().toLowerCase();
        const link = (s, showGroup) => el('button', { class: s.id === activeId ? 'active' : '', onclick: () => go(s.id) },
            s.label, showGroup && s.group ? el('small', { text: groups.get(s.group)?.label ?? s.group }) : null);
        const kids = [];
        if (q) {
            const hits = items.filter((s) => s.label.toLowerCase().includes(q) || (groups.get(s.group)?.label ?? '').toLowerCase().includes(q));
            kids.push(...hits.map((s) => link(s, true)));
            if (!hits.length) kids.push(el('p', { class: 'adm-muted', text: 'No section matches.' }));
        } else {
            kids.push(...items.filter((s) => !s.group).sort(byOrder).map((s) => link(s, false)));
            const ids = [...new Set(items.filter((s) => s.group).map((s) => s.group))];
            const defs = ids.map((id) => groups.get(id) ?? { id, label: id, order: 90 }).sort(byOrder);
            for (const g of defs) {
                const open = openGroups ? openGroups.has(g.id) : true;
                const expanded = open || g.id === activeGroup;
                kids.push(el('div', { class: 'adm-nav-group' },
                    el('button', { class: 'adm-nav-head', 'aria-expanded': String(expanded), onclick: () => {
                        openGroups = openGroups ?? new Set(defs.map((d) => d.id));
                        if (openGroups.has(g.id) && g.id !== activeGroup) openGroups.delete(g.id);
                        else openGroups.add(g.id);
                        store.set('adm.open', JSON.stringify([...openGroups]));
                        drawNav();
                    } }, el('span', { text: g.label }), el('span', { class: `adm-chev${expanded ? ' open' : ''}`, text: '▸' })),
                    expanded ? el('div', { class: 'adm-nav-items' }, ...items.filter((s) => s.group === g.id).sort(byOrder).map((s) => link(s, false))) : null));
            }
        }
        list.replaceChildren(...kids);
        const filter = $('admin-nav-filter');
        if (filter) filter.style.display = items.length > 7 ? '' : 'none';
    }

    const setNavOpen = (open) => $('admin-screen')?.classList.toggle('nav-open', open);

    function runCleanup() {
        for (const fn of leave) { try { fn(); } catch { /* ignore */ } }
        leave = [];
    }

    function firstSection() {
        const items = visible();
        const last = store.get('adm.last');
        if (last && items.some((s) => s.id === last)) return last;
        const top = items.filter((s) => !s.group).sort(byOrder)[0];
        if (top) return top.id;
        const g = [...groups.values()].sort(byOrder).find((x) => items.some((s) => s.group === x.id));
        return items.filter((s) => s.group === g?.id).sort(byOrder)[0]?.id ?? items[0]?.id ?? null;
    }

    /** Opens a section. `arg` is handed to its render (the player page gets the player's id). */
    async function go(id, arg) {
        const sec = sections.get(id);
        if (!sec || (sec.perm && !has(sec.perm))) {
            const fallback = firstSection();
            if (fallback && fallback !== id) return go(fallback);
            return gate('Nothing to show', 'Your role has no access to any panel section yet. Ask an owner.');
        }
        runCleanup();
        current = id;
        const token = ++navToken;
        if (!sec.hidden) store.set('adm.last', id);
        drawNav();
        setNavOpen(false);

        const crumbs = [groups.get(sec.group)?.label, sec.parent ? sections.get(sec.parent)?.label : null].filter(Boolean);
        const title = el('h2', { text: sec.title ?? sec.label });
        const head = el('div', { class: 'adm-head' }, crumbs.length ? el('div', { class: 'adm-crumbs', text: crumbs.join(' › ') }) : null, title);
        const view = el('div', { class: 'adm-view' });
        $('admin-main').replaceChildren(head, view);
        const ctx = {
            arg,
            me,
            alive: () => token === navToken,
            interval(fn, ms) { const t = setInterval(() => { if (token === navToken) fn(); }, ms); leave.push(() => clearInterval(t)); },
            onLeave(fn) { leave.push(fn); },
            setTitle(text) { title.textContent = text; },
            reload: () => go(id, arg),
        };
        try {
            await sec.render(view, ctx);
        } catch (e) {
            if (token !== navToken) return;
            view.replaceChildren(el('div', { class: 'adm-card' }, el('h3', { text: 'Could not load this' }), el('p', { class: 'adm-msg', text: e.message || e.code || 'Something went wrong' }),
                el('button', { text: 'Try again', onclick: () => go(id, arg) })));
        }
    }

    // ------------------------------------------------------------------ gate: login state + authenticator
    function gate(title, text, ...extra) {
        $('admin-screen').classList.add('gated');
        $('admin-main').replaceChildren(el('div', { class: 'adm-card' }, el('h2', { text: title }), el('p', { text }), ...extra));
    }

    async function boot() {
        if (booting) return;
        booting = true;
        try {
            runCleanup();
            $('admin-screen').classList.add('gated');
            $('admin-main').replaceChildren(el('p', { text: 'Loading...' }));
            if (!window.Auth?.user) return gate('Log in first', 'Log in to the game with your staff account, then open this page again (add #admin to the address).');
            try {
                me = await window.Auth.api('GET', '/admin/me', {});
            } catch (e) {
                return gate(e.code === 'forbidden' ? 'No access' : 'Error', e.code === 'forbidden' ? 'This account is not staff.' : e.message);
            }
            $('admin-role').textContent = me.role;
            if (!me.verified) return me.totp_enabled ? codeForm(false) : await setup2fa();
            startPanel();
        } finally {
            booting = false;
        }
    }

    function codeForm(confirmMode, secretCard) {
        const input = el('input', { inputmode: 'numeric', maxlength: '8', placeholder: '6-digit code', autocomplete: 'one-time-code' });
        const problem = el('p', { class: 'adm-msg' });
        const go2 = async () => {
            try {
                await window.Auth.api('POST', confirmMode ? '/admin/2fa/confirm' : '/admin/2fa/verify', { body: { code: input.value } });
                await boot();
            } catch (e) { problem.textContent = e.message || 'That did not work'; }
        };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go2(); });
        const card = el('div', { class: 'adm-card' }, el('h2', { text: 'Authenticator code' }),
            el('p', { text: confirmMode ? 'Enter the code the app shows now to finish.' : 'Open your authenticator app and type the current code for Apex Arena.' }),
            el('div', { class: 'adm-row' }, input, el('button', { class: 'primary', text: 'Continue', onclick: go2 })), problem);
        $('admin-screen').classList.add('gated');
        $('admin-main').replaceChildren(...[secretCard, card].filter(Boolean));
        input.focus();
    }

    async function setup2fa() {
        let data;
        try { data = await window.Auth.api('POST', '/admin/2fa/setup', { body: {} }); } catch (e) { return gate('Error', e.message); }
        codeForm(true, el('div', { class: 'adm-card' }, el('h2', { text: 'Set up two-step login' }),
            el('p', { text: 'Add this key to an authenticator app (Google Authenticator, Authy, 1Password...) as a time-based code:' }),
            el('div', { class: 'adm-secret', text: data.secret }),
            el('p', { class: 'adm-muted' }, el('a', { href: data.otpauth, text: 'or open it in the authenticator app' }))));
    }

    function startPanel() {
        const screen = $('admin-screen');
        screen.classList.remove('gated');
        const filter = $('admin-nav-filter');
        if (filter) filter.value = filterText = '';
        openGroups = loadOpen();
        const id = firstSection();
        drawNav();
        if (id) go(id);
        else gate('Nothing to show', 'Your role has no access to any panel section yet. Ask an owner.');
    }

    // ------------------------------------------------------------------ the API sections use
    const P = {
        el, api, when, say, run, table, ask, durationField, fmtMinutes, mountCards, has, go,
        presets: { TIMEOUTS, NETWORK, LIMITS },
        get me() { return me; },
        registerGroup(def) { groups.set(def.id, def); if (ready) drawNav(); },
        register(def) {
            sections.set(def.id, def);
            if (ready && me) drawNav();
        },
        addProfileCard(def) { addTo(profileCardDefs, def); },
        addOverviewCard(def) { addTo(overviewCardDefs, def); },
        get profileCards() { return profileCardDefs; },
        get overviewCards() { return overviewCardDefs; },
    };
    window.AdminPanel = P;

    // Section files push a function; run it now, or later for files that load before this one.
    const waiting = Array.isArray(window.AdminSections) ? window.AdminSections : [];
    window.AdminSections = { push(fn) { try { fn(P); } catch (e) { console.error('[admin] a section file failed:', e); } } };
    waiting.forEach((fn) => window.AdminSections.push(fn));

    // ------------------------------------------------------------------ page lifecycle
    const goBack = () => window.Router.go(window.Auth?.user ? 'home' : 'welcome');
    const onMenu = () => setNavOpen(!$('admin-screen').classList.contains('nav-open'));
    const onScrim = () => setNavOpen(false);
    const onFilter = (e) => { filterText = e.target.value; drawNav(); };

    Router.register('admin', {
        start() {
            const nav = $('admin-nav');
            nav.replaceChildren(el('input', { id: 'admin-nav-filter', class: 'adm-filter', placeholder: 'Jump to…', style: 'display:none' }), el('div', { id: 'admin-nav-list' }));
            $('admin-nav-filter').addEventListener('input', onFilter);
            $('admin-back').addEventListener('click', goBack);
            $('admin-menu').addEventListener('click', onMenu);
            $('admin-scrim').addEventListener('click', onScrim);
            ready = true;
            current = null;
            boot();
        },
        stop() {
            ready = false;
            navToken++;
            runCleanup();
            $('admin-back')?.removeEventListener('click', goBack);
            $('admin-menu')?.removeEventListener('click', onMenu);
            $('admin-scrim')?.removeEventListener('click', onScrim);
            $('admin-nav-filter')?.removeEventListener('input', onFilter);
            $('admin-main')?.replaceChildren();
            $('admin-nav')?.replaceChildren();
            $('admin-screen')?.classList.remove('nav-open');
        },
    });
})();