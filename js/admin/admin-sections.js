// Built-in admin panel sections. They use the same registry as any future section (see the top of admin.js).
(window.AdminSections = window.AdminSections || []).push((P) => {
    const { el, api, when, say, run, table, ask, has, go } = P;
    const { TIMEOUTS, NETWORK, LIMITS } = P.presets;
    const isBanned = (u) => !!u.banned && (!u.banned_until || u.banned_until > Date.now() / 1000);
    const tag = (text, bad = false) => el('span', { class: `adm-tag${bad ? ' bad' : ''}`, text });
    const banTag = (u) => (isBanned(u) ? tag(u.banned_until ? 'timed out' : 'banned', true) : 'ok');
    const hoursOf = (minutes) => (minutes === '' ? 0 : minutes / 60); // the server counts network bans in hours (0 = permanent)

    P.registerGroup({ id: 'players', label: 'Players', order: 10 });
    P.registerGroup({ id: 'moderation', label: 'Moderation', order: 20 });
    P.registerGroup({ id: 'system', label: 'Staff & system', order: 90 });

    // ------------------------------------------------------------------ overview (a stats row, then plug-in cards)
    P.register({
        id: 'overview', label: 'Overview', order: 0, perm: 'view_players',
        async render(view) {
            const o = await api('GET', '/admin/overview');
            const stat = (n, label) => el('div', { class: 'adm-card adm-stat' }, el('b', { text: n }), el('span', { text: label }));
            const total = Object.values(o.accounts).reduce((a, b) => a + b, 0);
            const grid = el('div', { class: 'adm-grid' });
            view.append(el('div', { class: 'adm-stats' }, stat(o.online, 'online now'), stat(total, 'accounts'), stat(o.banned, 'banned / timed out'), stat(o.ip_bans, 'network bans')), grid);
            P.mountCards(P.overviewCards, grid, o);
        },
    });

    P.addOverviewCard({
        id: 'accounts', order: 10, perm: 'view_players',
        render(card, o) {
            card.append(el('h3', { text: 'Accounts by login method' }), table(['Method', 'Accounts'], Object.entries(o.accounts).map(([m, n]) => ({ cells: [m, n] }))),
                el('p', { class: 'adm-muted', text: `Counts refresh every 10 minutes (${o.counts_age_seconds}s old).` }));
        },
    });

    P.addOverviewCard({
        id: 'recent', order: 20, perm: 'view_audit',
        async render(card) {
            const { entries } = await api('GET', '/admin/audit', undefined, { limit: '8' });
            card.append(el('h3', { text: 'Recent staff activity' }),
                table(['When', 'Who', 'Action', 'Target'], entries.map((e) => ({ cells: [when(e.at), e.actor_name, e.action, e.target_name] })), null, { page: 8 }),
                el('button', { text: 'Open the audit log', onclick: () => go('audit') }));
        },
    });

    // ------------------------------------------------------------------ players
    P.register({
        id: 'players', group: 'players', label: 'Find players', order: 10, perm: 'view_players',
        async render(view) {
            const input = el('input', { placeholder: 'Name, e-mail or id', style: 'flex:1;min-width:200px' });
            const results = el('div');
            const search = async () => {
                try {
                    const { users } = await api('GET', '/admin/users', undefined, { q: input.value });
                    results.replaceChildren(table(['Name', 'Login', 'Role', 'Status', 'Last seen'],
                        users.map((u) => ({ id: u.id, cells: [u.username ?? '(no name yet)', u.method, u.role, banTag(u), when(u.last_seen_at)] })), (id) => go('player', id), { empty: 'No player found. Type at least 2 characters.' }));
                } catch (e) { say(e.message); }
            };
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
            view.append(el('div', { class: 'adm-card' }, el('div', { class: 'adm-row' }, input, el('button', { class: 'primary', text: 'Search', onclick: search }))), results);
            input.focus();
        },
    });

    P.register({
        id: 'online', group: 'players', label: 'Online now', order: 20, perm: 'view_players',
        async render(view, ctx) {
            const draw = async () => {
                const { players } = await api('GET', '/admin/online');
                if (!ctx.alive()) return;
                view.replaceChildren(el('div', { class: 'adm-card' }, el('h3', { text: `${players.length} online (updates every 15 s)` }),
                    table(['Name', 'Login', 'Role', 'Devices', 'Last seen'], players.map((p) => ({ id: p.id, cells: [p.username ?? '-', p.method, p.role, p.devices, when(p.last_seen)] })), (id) => go('player', id))));
            };
            await draw();
            ctx.interval(() => draw().catch(() => {}), 15000);
        },
    });

    // ------------------------------------------------------------------ moderation
    P.register({
        id: 'bans', group: 'moderation', label: 'Bans & time-outs', order: 10, perm: 'view_players',
        async render(view) {
            const { bans } = await api('GET', '/admin/bans');
            view.append(el('div', { class: 'adm-card' }, el('h3', { text: `${bans.length} banned or timed-out player${bans.length === 1 ? '' : 's'}` }),
                table(['Name', 'Until', 'Shown to player', 'Private'], bans.map((b) => ({ id: b.id, cells: [b.username ?? '-', b.banned_until ? when(b.banned_until) : 'permanent', b.ban_public_reason, b.ban_reason] })), (id) => go('player', id))));
        },
    });

    P.register({
        id: 'networks', group: 'moderation', label: 'Network bans', order: 20, perm: 'view_players',
        async render(view, ctx) {
            const { bans } = await api('GET', '/admin/ip-bans');
            const add = has('ip_ban') ? el('button', { class: 'danger', text: 'Ban a network', onclick: async () => {
                const v = await ask('Ban a network (IP address)', [
                    { name: 'ip', label: 'IP address', required: true, hint: 'It is turned into an irreversible code at once; the address itself is never stored.' },
                    { name: 'hours', label: 'How long', duration: { presets: NETWORK, permanent: 'Permanent' } },
                    { name: 'public_reason', label: 'Reason shown to them' }, { name: 'private_reason', label: 'Private note', long: true }], 'Ban', true);
                if (v) run('Network banned', () => api('POST', '/admin/ip-bans', { ip: v.ip, hours: hoursOf(v.hours), public_reason: v.public_reason, private_reason: v.private_reason }), ctx.reload);
            } }) : null;
            view.append(el('div', { class: 'adm-card' }, el('h3', { text: 'Banned networks' }),
                el('p', { class: 'adm-muted', text: 'Only hashed codes are kept, so you can match and ban a network but never read the address. One network can be a whole school: prefer time-limited bans.' }), add,
                table(['Network id', 'Until', 'Shown', 'Private', 'By', ''], bans.map((b) => ({ cells: [b.ip_hash.slice(0, 8), b.expires_at ? when(b.expires_at) : 'permanent', b.public_reason, b.private_reason, b.created_by,
                    has('ip_ban') ? el('button', { text: 'Lift', onclick: () => run('Network ban lifted', () => api('DELETE', `/admin/ip-bans/${b.ip_hash}`), ctx.reload) }) : null] })))));
        },
    });

    P.register({
        id: 'rules', group: 'moderation', label: 'Username rules', order: 30, perm: 'edit_rules',
        async render(view, ctx) {
            const { rules, loaded } = await api('GET', '/admin/username-rules');
            const test = el('input', { placeholder: 'Try a name' });
            const out = el('span', { class: 'adm-muted' });
            view.append(el('div', { class: 'adm-card' }, el('h3', { text: 'Username filter' }),
                el('p', { class: 'adm-muted', text: `Loaded: ${loaded.exact} exact, ${loaded.contains} contains, ${loaded.regex} regex, ${loaded.allow} allow. Changes apply within about a minute (at once here).` }),
                el('div', { class: 'adm-row' }, test, el('button', { text: 'Test', onclick: async () => { out.textContent = (await api('POST', '/admin/username-rules/test', { username: test.value })).allowed ? 'allowed' : 'blocked'; } }), out,
                    el('button', { class: 'primary', text: 'Add rule', onclick: async () => {
                        const v = await ask('Add a rule', [
                            { name: 'kind', label: 'Kind', options: [['contains', 'Contains the text'], ['exact', 'Is exactly'], ['regex', 'Matches a pattern (regex)'], ['allow', 'Allowed word (exception)']] },
                            { name: 'pattern', label: 'Pattern', required: true }, { name: 'note', label: 'Note' }], 'Add');
                        if (v) run('Rule added', () => api('POST', '/admin/username-rules', v), ctx.reload);
                    } })),
                table(['#', 'Kind', 'Pattern', 'Note', ''], rules.map((r) => ({ cells: [r.id, r.kind, r.pattern, r.note, el('button', { class: 'danger', text: 'Delete', onclick: () => run('Rule deleted', () => api('DELETE', `/admin/username-rules/${r.id}`), ctx.reload) })] })))));
        },
    });

    // ------------------------------------------------------------------ staff & system
    P.register({
        id: 'audit', group: 'system', label: 'Audit log', order: 10, perm: 'view_audit',
        async render(view, ctx) {
            let before;
            let category = '';
            const select = el('select');
            const tbody = el('tbody');
            const more = el('button', { text: 'Load more' });
            const load = async (fresh) => {
                if (fresh) { before = undefined; tbody.replaceChildren(); }
                const res = await api('GET', '/admin/audit', undefined, { limit: '50', ...(before ? { before } : {}), ...(category ? { category } : {}) });
                if (!select.options.length) select.append(el('option', { value: '', text: 'Everything' }), ...res.categories.map((c) => el('option', { value: c.key, text: c.label })));
                for (const e of res.entries) {
                    const link = e.target_id && !/^(delete_account|ip_)/.test(e.action);
                    tbody.append(el('tr', link ? { class: 'click', onclick: () => go('player', e.target_id) } : {}, el('td', { text: when(e.at) }), el('td', { text: e.actor_name }), el('td', { text: e.action }), el('td', { text: e.target_name ?? '-' }), el('td', { text: e.detail ?? '' })));
                }
                if (res.entries.length) before = res.entries[res.entries.length - 1].id;
                more.disabled = res.entries.length < 50;
                if (fresh && !res.entries.length) tbody.append(el('tr', {}, el('td', { colspan: '5', class: 'adm-muted', text: 'Nothing here.' })));
            };
            more.addEventListener('click', () => load(false).catch((e) => say(e.message)));
            select.addEventListener('change', () => { category = select.value; load(true).catch((e) => say(e.message)); });
            view.append(el('div', { class: 'adm-card' }, el('div', { class: 'adm-row' }, el('label', { text: 'Show' }), select),
                el('div', { class: 'adm-scroll' }, el('table', { class: 'adm-table' }, el('thead', {}, el('tr', {}, ...['When', 'Who', 'Action', 'Target', 'Detail'].map((h) => el('th', { text: h })))), tbody)), more));
            await load(true);
        },
    });

    P.register({
        id: 'roles', group: 'system', label: 'Roles & permissions', order: 20, perm: 'manage_permissions',
        async render(view) {
            const data = await api('GET', '/admin/permissions');
            const roleNames = Object.keys(data.roles);
            const save = (body) => run('Saved', () => api('POST', '/admin/permissions', body));
            const tbody = el('tbody');
            let lastGroup = null;
            for (const p of data.permissions) {
                if (p.group !== lastGroup) {
                    lastGroup = p.group;
                    tbody.append(el('tr', { class: 'adm-group-row' }, el('td', { colspan: String(roleNames.length + 1), text: p.group ?? 'Other' })));
                }
                tbody.append(el('tr', {}, el('td', { text: p.label }), ...roleNames.map((r) => {
                    const box = el('input', { type: 'checkbox', 'aria-label': `${r}: ${p.label}` });
                    box.checked = data.roles[r].includes(p.key);
                    box.addEventListener('change', async () => {
                        if (!(await save({ role: r, perm: p.key, allowed: box.checked }))) box.checked = !box.checked;
                    });
                    return el('td', {}, box);
                })));
            }
            const limits = roleNames.map((r) => {
                const field = P.durationField({ presets: LIMITS, permanent: 'No limit', units: ['hours', 'days'], def: (data.limits[r] ?? 0) * 60 === 0 ? '' : data.limits[r] * 60, ends: false });
                return el('div', { class: 'adm-limit' }, el('label', { text: `${r}: longest time-out` }), field.node,
                    el('button', { text: 'Save', onclick: () => {
                        const err = field.error();
                        if (err) return say(err);
                        const minutes = field.value();
                        save({ role: r, timeout_max_hours: minutes === '' ? 0 : Math.ceil(minutes / 60) });
                    } }));
            });
            view.append(el('div', { class: 'adm-card' }, el('h3', { text: 'What each role may do' }),
                el('p', { class: 'adm-muted', text: 'Owners can always do everything. Changes apply at once. You can only change roles below your own.' }),
                el('div', { class: 'adm-scroll' }, el('table', { class: 'adm-table adm-matrix' }, el('thead', {}, el('tr', {}, el('th', { text: 'Permission' }), ...roleNames.map((r) => el('th', { text: r })))), tbody))),
                el('div', { class: 'adm-card' }, el('h3', { text: 'Longest time-out per role' }), ...limits));
        },
    });

    P.register({
        id: 'discord', group: 'system', label: 'Discord log', order: 30, perm: 'manage_discord',
        async render(view, ctx) {
            const s = await api('GET', '/admin/discord');
            const fact = (k, v) => el('div', { class: 'adm-kv-row' }, el('dt', { text: k }), el('dd', { text: v ?? '-' }));
            const status = el('div', { class: 'adm-card' }, el('h3', { text: 'Staff log in Discord' }));
            if (!s.configured) {
                status.append(el('p', { class: 'adm-msg', text: s.invalid_url ? 'DISCORD_WEBHOOK_URL is set, but it is not a valid Discord webhook address, so the log is off.' : 'Not connected yet.' }),
                    el('ol', { class: 'adm-steps' },
                        el('li', { text: 'In Discord: channel settings → Integrations → Webhooks → New webhook, then copy its URL.' }),
                        el('li', { text: 'In Render: add it to the auth server as DISCORD_WEBHOOK_URL and let it redeploy.' }),
                        el('li', { text: 'Come back here and press the test button.' })),
                    el('p', { class: 'adm-muted', text: 'Use a channel only staff can read: it also receives the private reasons.' }));
            } else {
                status.append(el('dl', { class: 'adm-kv' },
                    fact('Last message sent', s.last_ok_at ? when(s.last_ok_at) : 'nothing sent since the server started'),
                    fact('Sent / waiting / lost', `${s.sent} / ${s.queued} / ${s.dropped}`),
                    fact('Last problem', s.last_error ? `${s.last_error} (${when(s.last_error_at)})` : 'none'),
                    s.paused_until ? fact('Posting paused until', when(s.paused_until)) : null),
                el('p', { class: 'adm-muted', text: 'Everything is also kept in the audit log, so a message lost while Discord is down can still be read there.' }));
            }
            status.append(el('div', { class: 'adm-row' }, el('button', { class: 'primary', text: 'Send a test message', disabled: !s.configured,
                onclick: () => run('Test message', () => api('POST', '/admin/discord/test', {}), ctx.reload) })));

            const rows = s.categories.map((c) => {
                const box = el('input', { type: 'checkbox', id: `adm-cat-${c.key}` });
                box.checked = c.enabled;
                box.addEventListener('change', async () => {
                    if (!(await run(`${c.label} ${box.checked ? 'on' : 'off'}`, () => api('POST', '/admin/discord/categories', { key: c.key, enabled: box.checked })))) box.checked = !box.checked;
                });
                return el('label', { class: 'adm-switch', for: `adm-cat-${c.key}` }, box, el('span', { class: 'adm-dot', style: `background:#${c.color.toString(16).padStart(6, '0')}` }),
                    el('span', {}, el('b', { text: c.label }), el('small', { text: c.hint })));
            });
            view.append(status, el('div', { class: 'adm-card' }, el('h3', { text: 'What gets posted' }), ...rows));
        },
    });

    // ------------------------------------------------------------------ one player (opened from lists, not in the menu)
    P.register({
        id: 'player', parent: 'players', hidden: true, label: 'Player', perm: 'view_players',
        async render(view, ctx) {
            const id = ctx.arg;
            const p = await api('GET', `/admin/users/${id}`);
            const u = p.user;
            const me = P.me;
            const banned = isBanned(u);
            ctx.setTitle(u.username ?? '(no name yet)');

            const act = (label, path, build, opts = {}) => el('button', { class: opts.danger ? 'danger' : '', text: label, onclick: async () => {
                let body = {};
                if (build) { body = await build(); if (body === null) return; }
                run(label, () => api(opts.method || 'POST', `/admin/users/${id}${path}`, body), opts.after || ctx.reload);
            } });
            const reasons = [{ name: 'public_reason', label: 'Reason shown to the player' }, { name: 'private_reason', label: 'Private note (staff only)', long: true }];
            const ladder = ['player', 'moderator', 'admin', 'owner'];
            const roleOptions = ladder.slice(0, ladder.indexOf(me.role)).map((r) => [r, r[0].toUpperCase() + r.slice(1)]);
            const maxMinutes = (me.timeout_max_hours || 0) * 60;

            const groupsOfActions = [
                ['Moderation', [
                    has('logout_kick') && act('Log out / kick', '/logout', () => ask('Log this player out everywhere?', [{ name: 'reason', label: 'Note (optional)' }], 'Log out')),
                    has('timeout') && act('Time-out', '/timeout', () => ask('Time-out', [{ name: 'minutes', label: 'How long', duration: { presets: TIMEOUTS, max: maxMinutes } }, ...reasons], 'Time out', true), { danger: true }),
                    banned && has('unban') && act('Lift ban / time-out', '/unban'),
                    has('ban_permanent') && act('Ban for good', '/ban', () => ask('Ban for good', reasons, 'Ban', true), { danger: true }),
                    has('ip_ban') && el('button', { class: 'danger', text: 'Ban their network', onclick: async () => {
                        const v = await ask('Ban the network this player last used', [{ name: 'hours', label: 'How long', duration: { presets: NETWORK, permanent: 'Permanent' } }, ...reasons], 'Ban network', true);
                        if (v) run('Network banned', () => api('POST', '/admin/ip-bans', { user_id: id, hours: hoursOf(v.hours), public_reason: v.public_reason, private_reason: v.private_reason }), ctx.reload);
                    } }),
                ]],
                ['Account', [
                    has('reset_username') && act('Reset username', '/reset-username', () => ask('Reset this username? They must pick a new one.', [{ name: 'reason', label: 'Note (optional)' }], 'Reset', true), { danger: true }),
                    has('reset_terms') && act('Ask to accept terms again', '/reset-terms'),
                    has('multi_device') && act(u.multi_device_ok ? 'Forbid several devices' : 'Allow several devices', '/multi-device', () => ({ allow: !u.multi_device_ok })),
                    has('delete_account') && act('Delete account', '', () => ask(`Type the username (${u.username}) to delete this account for good`, [{ name: 'confirm', label: 'Username', required: true }], 'Delete', true), { danger: true, method: 'DELETE', after: () => go('players') }),
                ]],
                ['Staff', [
                    has('set_roles') && roleOptions.length > 1 && act('Set role', '/role', () => ask('Staff role', [{ name: 'role', label: 'Role', options: roleOptions, value: u.staff_role || 'player' }], 'Set')),
                    has('set_roles') && u.staff_role && act('Reset their two-step login', '/2fa-reset', () => ask('They will have to set up their authenticator app again.', [], 'Reset', true), { danger: true }),
                ]],
            ].map(([title, buttons]) => [title, buttons.filter(Boolean)]).filter(([, buttons]) => buttons.length);

            const facts = [['Id', u.id], ['Login', u.method], ['Role', u.staff_role || 'player'], ['Created', when(u.created_at)], ['Last seen', when(u.last_seen_at)], ['E-mail', u.email || '-'],
                ['Terms accepted', u.tos_accepted_at ? when(u.tos_accepted_at) : 'no'], ['Online now', p.online ? `yes (${p.online} device${p.online > 1 ? 's' : ''})` : 'no'], ['Several devices allowed', u.multi_device_ok ? 'yes' : 'no'],
                ['Ban', banned ? `${u.banned_until ? `until ${when(u.banned_until)}` : 'permanent'}; shown: ${u.ban_public_reason || '-'}; private: ${u.ban_reason || '-'}` : 'none']];

            view.append(...[
                el('div', { class: 'adm-card' }, el('div', { class: 'adm-row' }, el('button', { text: '← Players', onclick: () => go('players') }), banned ? tag(u.banned_until ? 'timed out' : 'banned', true) : null, u.staff_role ? tag(u.staff_role) : null, p.online ? tag('online') : null),
                    el('dl', { class: 'adm-kv' }, ...facts.map(([k, v]) => el('div', { class: 'adm-kv-row' }, el('dt', { text: k }), el('dd', { text: String(v) }))))),
                groupsOfActions.length ? el('div', { class: 'adm-card' }, el('h3', { text: 'Actions' }),
                    ...groupsOfActions.map(([title, buttons]) => el('div', { class: 'adm-actions' }, el('h4', { text: title }), el('div', { class: 'adm-row' }, ...buttons)))) : null,
                el('div', { class: 'adm-card' }, el('h3', { text: 'Devices logged in' }), table(['Since', 'Last used', 'Network', 'Browser'], p.sessions.map((s) => ({ cells: [when(s.created_at), when(s.last_used_at), s.ip_hash, s.ua] })))),
                el('div', { class: 'adm-card' }, el('h3', { text: 'Other accounts on the same network' }), table(['Name', 'Login'], p.same_network.map((s) => ({ id: s.id, cells: [s.username ?? '-', s.method] })), (other) => go('player', other))),
                el('div', { class: 'adm-card' }, el('div', { class: 'adm-row' }, el('h3', { text: 'Private notes', style: 'flex:1;margin:0' }),
                    has('notes') ? act('Add note', '/note', () => ask('Private note', [{ name: 'text', label: 'Note', long: true, required: true }], 'Save')) : null),
                    table(['When', 'By', 'Note'], p.notes.map((n) => ({ cells: [when(n.at), n.author, n.text] })), null, { page: 10 }))].filter(Boolean));

            if (has('view_audit')) {
                const history = el('div', { class: 'adm-card' }, el('h3', { text: 'History' }));
                view.append(history);
                api('GET', '/admin/audit', undefined, { target: id, limit: '30' }).then(({ entries }) => {
                    history.append(table(['When', 'Who', 'Action', 'Detail'], entries.map((e) => ({ cells: [when(e.at), e.actor_name, e.action, e.detail] })), null, { page: 10, empty: 'No staff actions on this player yet.' }));
                }).catch((e) => history.append(el('p', { class: 'adm-msg', text: e.message })));
            }
            const extra = el('div', { class: 'adm-view' });
            view.append(extra);
            P.mountCards(P.profileCards, extra, u, ctx);
        },
    });
});