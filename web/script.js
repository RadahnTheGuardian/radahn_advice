/*
radahn_tablon
Copyright (c) 2025 Radahan. All rights reserved.
Licensed under the Radahan Personal Use License. See LICENSE.
You may use/modify on your server, but you may NOT redistribute/sell/transfer.
*/

const CONFIG = {
    roles: {
        denied: { label: 'Denegado', canPost: false, canImage: false, canEditAny: false },
        user: { label: 'Ciudadano', canPost: true, canImage: false, canEditAny: false },
        vip: { label: 'VIP', canPost: true, canImage: true, canEditAny: false },
        admin: { label: 'Admin', canPost: true, canImage: true, canEditAny: true }
    },
    allowPreviewWithoutImagePermission: false,
    standalonePreview: false,
    locations: {
        police: { name: "TABLÓN LSPD", logoQuery: "GTA V Los Santos Police Dept logo badge transparent" },
        hospital: { name: "TABLÓN EMS", logoQuery: "GTA V EMS Mount Zonah logo symbol transparent" }
    },
    pageSize: 5, // 3 Arriba + 2 Abajo
    maxPages: 15
};

function prettyLogoLabel(file) {
    const s = String(file || '');
    const base = s.replace(/\.[a-z0-9]+$/i, '');
    return base.replace(/[_-]+/g, ' ').trim() || s;
}

const state = {
    isOpen: false, role: 'user', location: 'police', page: 1,
    // ads[boardId][index] = ad
    // No asumimos boards fijos (se crean desde el panel admin).
    ads: {}, viewingAdIndex: null,
    serverId: null,
    adminOpen: false,
    adminPlayers: [],
    adminBoards: [],
    adminJobRestrictions: [],
    board: null,
    adminRefreshing: false
};

const ALLOWED_RICH_TAGS = new Set(['DIV', 'P', 'BR', 'SPAN', 'B', 'STRONG', 'I', 'EM']);
const ALLOWED_RICH_STYLE_PROPS = new Set(['text-align', 'font-size', 'font-weight', 'font-style', 'display', 'width']);

const NUI_RESOURCE = (typeof GetParentResourceName === 'function')
    ? GetParentResourceName()
    : 'radahn_tablon';

function ensureAdminPanel() {
    if (document.getElementById('admin-root')) return;

    const root = document.getElementById('ui-container') || document.body;
    const wrap = document.createElement('div');
    wrap.id = 'admin-root';
    // Empieza oculto; se muestra solo cuando adminToggle(true)
    wrap.className = 'hidden pointer-events-auto fixed inset-0 z-[120] flex items-center justify-center';
    wrap.innerHTML = `
        <div id="admin-app-container" class="w-[950px] h-[650px] bg-radahn-bg rounded-2xl shadow-2xl flex flex-col border border-gray-800 relative ring-1 ring-white/5">

            <header class="p-6 border-b border-gray-800 flex justify-between items-center bg-radahn-surface/80 backdrop-blur-md shrink-0 rounded-t-2xl z-20">
                <div>
                    <h1 class="text-3xl font-extrabold text-radahn-accent tracking-tight uppercase drop-shadow-sm flex items-center gap-2">
                        <span class="material-symbols-outlined text-3xl">swords</span> Radahn Advice
                    </h1>
                    <p class="text-radahn-muted text-xs font-mono tracking-widest mt-1 opacity-70 pl-1">ADMINISTRATION SYSTEM V.2.1</p>
                </div>

                <div class="flex bg-gray-900/80 p-1.5 rounded-lg gap-1 border border-gray-800 shadow-inner">
                    <button id="admin-tab-btn-boards" onclick="app.adminSwitchTab('boards')" class="px-6 py-2 rounded-md text-sm font-bold transition-all duration-200 bg-radahn-accent text-white shadow-lg flex items-center gap-2">
                        <span class="material-symbols-outlined text-base">dashboard</span>
                        Tablones
                    </button>
                    <button id="admin-tab-btn-players" onclick="app.adminSwitchTab('players')" class="px-6 py-2 rounded-md text-sm font-bold transition-all duration-200 text-radahn-muted hover:text-white hover:bg-gray-800 flex items-center gap-2">
                        <span class="material-symbols-outlined text-base">group</span>
                        Jugadores
                    </button>
                </div>
            </header>

            <main class="flex-1 overflow-hidden p-6 bg-radahn-bg relative">
                <div id="admin-tab-boards" class="admin-tab-content active">
                    <div class="flex justify-between items-center mb-5 shrink-0">
                        <h2 class="text-xl text-white font-semibold flex items-center gap-2">
                            <span class="material-symbols-outlined text-radahn-accent">grid_view</span>
                            Tablones Activos
                        </h2>
                        <div class="flex gap-3">
                            <button id="admin-btn-refresh-boards" onclick="app.adminRefresh()" class="flex items-center gap-2 px-4 py-2.5 rounded-full bg-gray-800 hover:bg-gray-700 text-white font-bold text-sm border border-gray-700">
                                <span class="material-symbols-outlined text-lg">refresh</span>
                                ACTUALIZAR
                            </button>
                            <button onclick="app.adminOpenCreateModal()" class="group flex items-center gap-2 px-5 py-2.5 rounded-full bg-radahn-accent hover:bg-radahn-hover text-white font-bold text-sm shadow-lg shadow-red-900/20 transition-all hover:scale-105 active:scale-95 border border-red-500">
                                <span class="material-symbols-outlined text-lg">add</span>
                                <span>CREAR TABLÓN</span>
                            </button>
                        </div>
                    </div>

                    <div id="admin-boards-list" class="flex-1 overflow-y-auto custom-scroll space-y-3 pr-2 pb-2"></div>
                </div>

                <div id="admin-tab-players" class="admin-tab-content">
                    <div class="flex items-center gap-4 mb-4 bg-gray-900/40 p-3 rounded-xl border border-gray-800 shrink-0 backdrop-blur-sm">
                        <div class="w-1/2">
                            <label class="block text-[10px] text-gray-400 mb-1 uppercase font-bold tracking-wider">Buscar Jugador</label>
                            <div class="relative group">
                                <input type="text" id="admin-player-search" oninput="app.adminFilterPlayers()" placeholder="Nombre o ID..." class="w-full bg-radahn-surface text-white text-sm border border-gray-700 rounded-lg py-2.5 pl-9 pr-4 focus:outline-none focus:border-red-600 focus:ring-1 focus:ring-red-600 transition-colors hover:border-gray-600 placeholder-gray-600">
                                <span class="material-symbols-outlined absolute left-3 top-2.5 text-gray-500 pointer-events-none text-lg group-hover:text-white transition-colors">search</span>
                            </div>
                        </div>
                        <div class="flex-1 flex justify-end items-center gap-3">
                            <div class="h-8 w-[1px] bg-gray-700"></div>
                            <div class="text-right">
                                <p class="text-white text-xs font-bold">PERMISOS GLOBALES</p>
                                <p class="text-[10px] text-gray-400">Lista total de usuarios</p>
                            </div>
                            <div class="w-10 h-10 rounded-lg bg-gray-800 flex items-center justify-center border border-gray-700">
                                <span class="material-symbols-outlined text-gray-400">manage_accounts</span>
                            </div>
                            <button id="admin-btn-refresh-players" onclick="app.adminRefresh()" class="px-4 py-2 rounded-lg bg-radahn-accent hover:bg-radahn-hover text-white font-bold text-sm border border-red-500">Actualizar</button>
                        </div>
                    </div>

                    <div class="grid grid-cols-12 gap-4 px-4 py-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider border-b border-gray-800 mb-2 shrink-0 select-none bg-gray-900/20 rounded-t-lg">
                        <div class="col-span-5 pl-2">Identidad del Jugador</div>
                        <div class="col-span-2 text-center">Estado</div>
                        <div class="col-span-5 text-center">Nivel de Permiso</div>
                    </div>

                    <div id="admin-players-list" class="flex-1 overflow-y-auto custom-scroll space-y-2 pr-2 pb-2"></div>
                </div>
            </main>

            <div id="admin-modal-create" class="absolute inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center opacity-0 pointer-events-none transition-opacity duration-300">
                <div id="admin-modal-content" class="bg-radahn-surface border border-gray-700 p-8 rounded-2xl w-96 shadow-2xl transform scale-95 transition-transform duration-300 relative overflow-hidden">
                    <div class="absolute top-0 right-0 -mt-4 -mr-4 w-24 h-24 bg-radahn-accent opacity-10 rounded-full blur-2xl pointer-events-none"></div>

                    <div class="flex justify-between items-start mb-6 relative z-10">
                        <h3 class="text-2xl font-bold text-white flex items-center gap-2">
                            <span class="material-symbols-outlined text-radahn-accent">add_circle</span> Nuevo Tablón
                        </h3>
                        <button onclick="app.adminCloseCreateModal()" class="text-gray-500 hover:text-white transition-colors bg-gray-800 hover:bg-gray-700 rounded-full p-1">
                            <span class="material-symbols-outlined text-lg">close</span>
                        </button>
                    </div>

                    <div class="space-y-5 relative z-10">
                        <div>
                            <label class="block text-xs font-bold text-gray-400 uppercase mb-1.5 tracking-wider">Nombre</label>
                            <input type="text" id="admin-input-board-name" placeholder="Ej. Tablón Criminal" class="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-3 text-white placeholder-gray-600 focus:outline-none focus:border-red-600 focus:ring-1 focus:ring-red-600 transition-all">
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-400 uppercase mb-1.5 tracking-wider">Prop (Modelo)</label>
                            <div class="relative">
                                <input type="text" id="admin-input-board-prop" value="prop_cork_board" class="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-3 text-white font-mono text-sm focus:outline-none focus:border-red-600 focus:ring-1 focus:ring-red-600 transition-all pr-10">
                                <span class="material-symbols-outlined absolute right-3 top-3 text-gray-500 text-lg">view_in_ar</span>
                            </div>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-400 uppercase mb-1.5 tracking-wider">Restricción (Job)</label>
                            <div class="relative">
                                <select id="admin-input-board-job" onchange="app.adminOnJobRestrictionChange()" class="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-red-600 focus:ring-1 focus:ring-red-600 transition-all">
                                    <option value="all">Todos</option>
                                </select>
                                <span class="material-symbols-outlined absolute right-3 top-3 text-gray-500 text-lg">badge</span>
                            </div>
                            <p class="text-[10px] text-gray-500 mt-1">Si eliges un job, solo ese job podrá publicar.</p>
                        </div>
                        <div>
                            <label class="block text-xs font-bold text-gray-400 uppercase mb-1.5 tracking-wider">Logo</label>
                            <div class="relative">
                                <select id="admin-input-board-logo" class="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-red-600 focus:ring-1 focus:ring-red-600 transition-all">
                                    <option value="">Sin logo</option>
                                </select>
                                <span class="material-symbols-outlined absolute right-3 top-3 text-gray-500 text-lg">image</span>
                            </div>
                            <p class="text-[10px] text-gray-500 mt-1">Se muestra en el centro del tablón.</p>
                        </div>
                    </div>

                    <div class="flex gap-3 mt-8 pt-4 border-t border-gray-700/50 relative z-10">
                        <button onclick="app.adminCloseCreateModal()" class="flex-1 px-4 py-2.5 rounded-lg bg-gray-800 text-gray-300 hover:bg-gray-700 transition-colors font-bold text-sm tracking-wide">CANCELAR</button>
                        <button onclick="app.adminSubmitCreateBoard()" class="flex-1 px-4 py-2.5 rounded-lg bg-radahn-accent text-white hover:bg-radahn-hover transition-colors font-bold text-sm shadow-lg shadow-red-900/20 tracking-wide">CREAR</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    root.appendChild(wrap);
}

function renderAdminBoards() {
    const list = document.getElementById('admin-boards-list');
    if (!list) return;
    list.innerHTML = '';

    const boards = Array.isArray(state.adminBoards) ? state.adminBoards : [];
    if (!boards.length) {
        list.innerHTML = `
            <div class="flex flex-col items-center justify-center h-40 text-gray-400 opacity-60">
                <span class="material-symbols-outlined text-4xl mb-2">inbox</span>
                <span class="text-xs font-bold uppercase">Sin tablones</span>
            </div>
        `;
        return;
    }

    boards.forEach(board => {
        const label = escapeHtml(board?.label || board?.id || 'Tablón');
        const model = escapeHtml(board?.data?.model || '');
        const id = escapeAttr(board?.id || '');

        const coords = board?.data?.coords;
        const hasCoords = coords && typeof coords === 'object'
            && Number.isFinite(Number(coords.x))
            && Number.isFinite(Number(coords.y))
            && Number.isFinite(Number(coords.z));

        const goDisabled = hasCoords ? '' : 'disabled';
        const goCls = hasCoords
            ? 'px-3 py-2 rounded-lg bg-gray-800 text-white hover:bg-gray-700 border border-gray-700 font-bold text-xs flex items-center gap-1.5'
            : 'px-3 py-2 rounded-lg bg-gray-900 text-gray-500 border border-gray-800 font-bold text-xs cursor-not-allowed opacity-60';

        const goPayload = hasCoords
            ? `data-x="${escapeAttr(coords.x)}" data-y="${escapeAttr(coords.y)}" data-z="${escapeAttr(coords.z)}"`
            : '';
        const item = document.createElement('div');
        item.className = 'bg-radahn-surface p-4 rounded-xl border border-gray-700 flex justify-between items-center group hover:border-red-600 transition-all duration-200 shadow-sm hover:shadow-md hover:bg-[#2a2a2a]';
        item.innerHTML = `
            <div class="flex items-center gap-4 min-w-0">
                <div class="w-12 h-12 rounded-lg bg-gray-800 flex items-center justify-center text-radahn-accent shadow-inner border border-gray-700">
                    <span class="material-symbols-outlined text-2xl">table_chart</span>
                </div>
                <div class="min-w-0">
                    <h3 class="font-bold text-gray-200 text-base group-hover:text-white transition-colors truncate">${label}</h3>
                    <div class="flex items-center gap-2 mt-1">
                        <span class="text-[10px] text-gray-400 font-mono tracking-wide uppercase truncate">${escapeHtml(board?.id || '')}</span>
                        ${model ? `<span class="text-[10px] text-gray-500 font-mono tracking-wide uppercase truncate">${model}</span>` : ''}
                    </div>
                </div>
            </div>
            <div class="flex items-center gap-2">
                <button ${goDisabled} ${goPayload} onclick="app.adminGoToBoard('${id}', this)" class="${goCls}"><span class="material-symbols-outlined text-[16px]">near_me</span> IR</button>
                <button onclick="app.adminDeleteBoard('${id}')" class="opacity-0 group-hover:opacity-100 w-9 h-9 flex items-center justify-center rounded-lg bg-gray-800 text-gray-400 hover:bg-red-500 hover:text-white transition-all transform translate-x-2 group-hover:translate-x-0 border border-gray-700 hover:border-red-400">
                    <span class="material-symbols-outlined text-lg">delete</span>
                </button>
            </div>
        `;
        list.appendChild(item);
    });
}

function renderAdminPlayers(filterTerm = '') {
    const list = document.getElementById('admin-players-list');
    if (!list) return;
    list.innerHTML = '';

    const term = String(filterTerm || '').toLowerCase();
    const players = Array.isArray(state.adminPlayers) ? state.adminPlayers : [];
    const filteredPlayers = players.filter(player =>
        String(player?.name || '').toLowerCase().includes(term)
        || String(player?.id ?? '').includes(term)
    );

    if (filteredPlayers.length === 0) {
        list.innerHTML = `
            <div class="flex flex-col items-center justify-center h-40 text-gray-400 opacity-60">
                <span class="material-symbols-outlined text-4xl mb-2">search_off</span>
                <span class="text-xs font-bold uppercase">No se encontraron jugadores</span>
            </div>
        `;
        return;
    }

    filteredPlayers.forEach(player => {
        const item = document.createElement('div');
        item.className = 'grid grid-cols-12 gap-4 items-center bg-[#262626]/40 p-3 rounded-lg border border-transparent hover:border-gray-700 hover:bg-[#262626] transition-all group';

        const isOnline = !!player.isOnline;
        const statusDot = isOnline ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]' : 'bg-gray-600';
        const statusText = isOnline ? 'ONLINE' : 'OFFLINE';
        const statusClass = isOnline ? 'text-green-400' : 'text-gray-500';

        const permission = (player.permission === 'vip' || player.permission === 'denied') ? player.permission : 'allowed';
        const getBtnClass = (type) => {
            let cls = 'status-btn w-full py-1.5 rounded-md text-[10px] font-bold tracking-wider uppercase ';
            if (permission === type) cls += `active ${type}`;
            return cls;
        };

        const identifier = String(player.identifier || '');
        const canEdit = !!identifier;
        const disabledAttr = canEdit ? '' : 'disabled';

        item.innerHTML = `
            <div class="col-span-5 flex items-center gap-3 pl-2 min-w-0">
                <div class="relative">
                    <div class="w-9 h-9 rounded-full bg-gray-800 flex items-center justify-center text-xs font-bold text-white border border-gray-600 shadow-sm group-hover:border-gray-500 transition-colors">
                        ${escapeHtml(String(player.name || '').substring(0, 2).toUpperCase())}
                    </div>
                    <div class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#262626] ${statusDot}"></div>
                </div>
                <div class="flex flex-col min-w-0">
                    <span class="text-sm font-semibold text-gray-200 leading-tight group-hover:text-white truncate">${escapeHtml(player.name || '')}</span>
                    <span class="text-[10px] text-gray-400">ID: <span class="font-mono text-gray-300">${escapeHtml(String(player.id ?? ''))}</span></span>
                </div>
            </div>
            <div class="col-span-2 text-center">
                <span class="text-[10px] font-bold tracking-widest ${statusClass}">${statusText}</span>
            </div>
            <div class="col-span-5 flex justify-end gap-2 pr-2 ${canEdit ? '' : 'opacity-50'}">
                <button ${disabledAttr} onclick="app.adminSetPermission('${escapeAttr(identifier)}','allowed')" class="${getBtnClass('allowed')}">Permitido</button>
                <button ${disabledAttr} onclick="app.adminSetPermission('${escapeAttr(identifier)}','vip')" class="${getBtnClass('vip')}">VIP</button>
                <button ${disabledAttr} onclick="app.adminSetPermission('${escapeAttr(identifier)}','denied')" class="${getBtnClass('denied')}">Denegado</button>
            </div>
        `;
        list.appendChild(item);
    });
}

async function nuiPost(name, data) {
    const payload = data ?? {};
    try {
        const res = await fetch(`https://${NUI_RESOURCE}/${name}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=UTF-8' },
            body: JSON.stringify(payload)
        });
        const json = await res.json().catch(() => ({}));
        console.log('[NUI->CLIENT]', name, payload, '=>', json);
        return json;
    } catch (err) {
        console.log('[NUI->CLIENT][ERR]', name, payload, err);
        return { ok: false, error: String(err) };
    }
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
    return escapeHtml(value).replace(/\n/g, ' ');
}

function richToPlain(html) {
    try {
        const div = document.createElement('div');
        div.innerHTML = String(html ?? '');
        return (div.textContent || '').trim();
    } catch {
        return '';
    }
}

function isRichEmpty(html) {
    return !richToPlain(html);
}

function isModelEmpty(model) {
    if (!model || typeof model !== 'object') return true;
    const blocks = Array.isArray(model.blocks) ? model.blocks : [];
    for (const b of blocks) {
        const runs = Array.isArray(b?.runs) ? b.runs : [];
        for (const r of runs) {
            const t = String(r?.text ?? '');
            if (t.trim()) return false;
        }
    }
    return true;
}

function modelToHtml(model) {
    if (!model || typeof model !== 'object') return '';
    const blocks = Array.isArray(model.blocks) ? model.blocks : [];
    const parts = [];

    const sizeToEm = (sz) => {
        const n = Number(sz);
        if (n >= 3) return '2em';
        if (n >= 2) return '1.5em';
        return null;
    };

    for (const b of blocks) {
        const runs = Array.isArray(b?.runs) ? b.runs : [];
        const runHtml = [];
        for (const r of runs) {
            const text = String(r?.text ?? '');
            if (!text) continue;

            let h = escapeHtml(text).replace(/\n/g, '<br>');
            if (r?.i) h = `<i>${h}</i>`;
            if (r?.b) h = `<b>${h}</b>`;

            const styles = [];
            const em = sizeToEm(r?.sz);
            if (em) styles.push(`font-size: ${em}`);
            if (r?.a === 'center' || r?.a === 'right' || r?.a === 'left') {
                styles.push('display: inline-block');
                styles.push('width: 100%');
                styles.push(`text-align: ${r.a}`);
            }
            if (styles.length) h = `<span style="${styles.join('; ')}">${h}</span>`;

            runHtml.push(h);
        }
        parts.push(`<div>${runHtml.join('')}</div>`);
    }
    return parts.join('');
}

function editorHtmlToContentModel(rawHtml) {
    const safeHtml = sanitizeRichHtml(rawHtml || '');
    const root = document.createElement('div');
    root.innerHTML = safeHtml;

    const blocks = [];
    let currentRuns = [];

    const pushBlock = () => {
        if (!currentRuns.length) {
            // mantenemos bloques vacíos fuera
            return;
        }
        blocks.push({ runs: currentRuns });
        currentRuns = [];
    };

    const pickAlign = (node) => {
        let el = node;
        while (el && el.nodeType === Node.ELEMENT_NODE) {
            const style = (el.getAttribute && el.getAttribute('style')) || '';
            const m = style.match(/text-align\s*:\s*(left|center|right)/i);
            if (m) return m[1].toLowerCase();
            el = el.parentElement;
        }
        return null;
    };

    const pickSize = (node) => {
        let el = node;
        while (el && el.nodeType === Node.ELEMENT_NODE) {
            const style = (el.getAttribute && el.getAttribute('style')) || '';
            if (/font-size\s*:\s*1\.5em/i.test(style)) return 2;
            if (/font-size\s*:\s*2em/i.test(style)) return 3;
            el = el.parentElement;
        }
        return 1;
    };

    const pickMark = (node, tagNames) => {
        let el = node;
        while (el && el.nodeType === Node.ELEMENT_NODE) {
            const tag = (el.tagName || '').toUpperCase();
            if (tagNames.has(tag)) return true;
            el = el.parentElement;
        }
        return false;
    };

    const walk = (node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            const text = node.nodeValue || '';
            if (!text) return;
            const parent = node.parentElement;
            currentRuns.push({
                text,
                b: pickMark(parent, new Set(['B', 'STRONG'])),
                i: pickMark(parent, new Set(['I', 'EM'])),
                sz: pickSize(parent),
                a: pickAlign(parent)
            });
            return;
        }

        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const el = node;
        const tag = el.tagName.toUpperCase();

        if (tag === 'BR') {
            currentRuns.push({ text: '\n', sz: 1 });
            return;
        }

        if (tag === 'DIV' || tag === 'P') {
            // bloque nuevo
            // si el div/p tiene texto previo acumulado, lo cerramos
            if (currentRuns.length) pushBlock();
            [...el.childNodes].forEach(walk);
            pushBlock();
            return;
        }

        [...el.childNodes].forEach(walk);
    };

    [...root.childNodes].forEach(walk);
    pushBlock();

    return { v: 1, blocks };
}

function sanitizeRichHtml(html) {
    const root = document.createElement('div');
    root.innerHTML = String(html ?? '');

    const sanitizeNode = (node) => {
        if (node.nodeType === Node.TEXT_NODE) return;
        if (node.nodeType !== Node.ELEMENT_NODE) {
            node.remove();
            return;
        }

        const el = node;
        const tag = el.tagName.toUpperCase();
        if (!ALLOWED_RICH_TAGS.has(tag)) {
            const frag = document.createDocumentFragment();
            while (el.firstChild) frag.appendChild(el.firstChild);
            el.replaceWith(frag);
            return;
        }

        // Elimina atributos peligrosos (solo deja style controlado)
        [...el.attributes].forEach((attr) => {
            const name = attr.name.toLowerCase();
            if (name === 'style') return;
            el.removeAttribute(attr.name);
        });

        const style = el.getAttribute('style');
        if (style) {
            const kept = [];
            style.split(';').forEach((chunk) => {
                const parts = chunk.split(':');
                if (parts.length < 2) return;
                const prop = parts[0].trim().toLowerCase();
                const val = parts.slice(1).join(':').trim();
                if (!prop || !val) return;
                if (!ALLOWED_RICH_STYLE_PROPS.has(prop)) return;
                kept.push(`${prop}: ${val}`);
            });
            if (kept.length) el.setAttribute('style', kept.join('; '));
            else el.removeAttribute('style');
        }

        [...el.childNodes].forEach(sanitizeNode);
    };

    [...root.childNodes].forEach(sanitizeNode);
    return root.innerHTML;
}

    function normalizeRole(input) {
        const r = String(input || '').trim().toLowerCase();
        return r || 'user';
    }

    function normalizeImageUrl(input) {
        const raw = String(input || '').trim();
        if (!raw) return '';
        // Permitimos rutas internas (/image?..., /gen?...) tal cual
        if (raw.startsWith('/')) return raw;
        // Si el usuario pega un dominio sin esquema, asumimos https
        if (!/^https?:\/\//i.test(raw)) return `https://${raw}`;
        return raw;
    }

    function randomPinVariant() {
        const variants = ['pin--red', 'pin--blue', 'pin--green', 'pin--yellow'];
        return variants[Math.floor(Math.random() * variants.length)];
    }

const app = {
    init: () => {
        // Sin seed en JS: los anuncios vienen del cliente (requestState / payload)
    },

    upsertServerAd: (boardId, index, ad) => {
        if (!state.ads[boardId]) state.ads[boardId] = {};
        state.ads[boardId][index] = ad;
    },

    toggleUI: (show) => {
        state.isOpen = show;
        const container = document.getElementById('ui-container');
        const startScreen = document.getElementById('start-screen');
        if (show) {
            if (startScreen) startScreen.classList.add('hidden');
            if (container) {
                container.innerHTML = app.getMainHTML();
                container.classList.remove('pointer-events-none');
                app.renderBoard();
            }
        } else {
            if (container) {
                container.innerHTML = '';
                container.classList.add('pointer-events-none');
            }
            // Limpieza total: no dejamos overlays/DOM extra activos
            if (startScreen) {
                startScreen.classList.add('hidden');
                startScreen.innerHTML = '';
            }
        }
    },

    requestClose: async () => {
        await nuiPost('close', { reason: 'ui' });
        app.toggleUI(false);
    },


    getMainHTML: () => {
        return `
				<div class="fixed inset-0 bg-black/80 flex items-center justify-center p-4 perspective-[1500px]">
                    
					<!-- TABLÓN (BOARD) -->
					<div class="relative w-full max-w-[1400px] h-[90vh] wood-frame shadow-2xl flex flex-col rounded-sm animate-enter pointer-events-auto select-none overflow-hidden">
						<div class="absolute inset-0 cork-texture pointer-events-none z-0"></div>
                        
						<!-- HEADER: TÍTULO -->
						<div class="relative z-10 w-full pt-6 pb-2 flex justify-center pointer-events-none shrink-0">
							<div class="bg-[#f2f2f2] px-8 py-2 shadow-lg transform rotate-[-0.5deg] border border-gray-400 paper-base relative mb-2 z-10">
                                <div class="pin pin--red"></div>
								<h1 class="font-marker text-3xl text-gray-800 tracking-wide" id="board-title">...</h1>
							</div>
						</div>

						<!-- CONTENIDO GRID -->
						<div class="relative z-10 flex-grow flex flex-col px-12 pb-4 gap-6 overflow-hidden">
                            
							<!-- FILA SUPERIOR (3 SLOTS VERTICALES A4) -->
							<!-- He reducido el alto disponible y aumentado el gap para forzar que los hijos (hojas) sean más pequeños -->
							<div class="h-[50%] w-full grid grid-cols-3 gap-12 px-20 items-center justify-items-center" id="row-top"></div>
                            
							<!-- FILA INFERIOR (2 SLOTS HORIZONTALES + LOGO) -->
							<div class="flex-grow grid grid-cols-3 gap-8 items-center px-4" id="row-bottom">
								<!-- Slot 4 (Izquierda) -->
								<div class="h-full w-full flex items-center justify-center p-4" id="slot-3-container"></div>
                                
								<!-- LOGO CENTRAL -->
								<div class="h-full w-full flex items-center justify-center relative pointer-events-none">
									 <div class="h-44 w-44 drop-shadow-2xl opacity-90 transition-transform hover:scale-105 duration-500 pointer-events-auto">
										<img id="board-logo" src="" class="w-full h-full object-contain filter contrast-110" alt="Logo">
									 </div>
								</div>

								<!-- Slot 5 (Derecha) -->
								<div class="h-full w-full flex items-center justify-center p-4" id="slot-4-container"></div>
							</div>
						</div>

						<!-- FOOTER: PAGINACIÓN -->
						<div class="relative z-20 w-full h-20 bg-gradient-to-t from-black/40 to-transparent flex items-center justify-center pb-4 pt-2 shrink-0">
							 <div class="bg-white/95 px-8 py-2 rounded-full shadow-2xl border border-gray-300 flex items-center gap-8 pointer-events-auto backdrop-blur-sm transform translate-y-[-5px]">
								<button onclick="app.prevPage()" class="text-gray-700 hover:text-blue-600 active:scale-90 transition-transform flex items-center justify-center w-10 h-10 rounded-full hover:bg-gray-100">
									<span class="material-symbols-outlined text-4xl">arrow_left</span>
								</button>
                                
								<div class="flex flex-col items-center leading-none px-4 border-x border-gray-300">
									<span class="text-[9px] uppercase text-gray-400 font-bold tracking-[0.2em]">Página</span>
									<span id="page-display" class="font-hud font-bold text-2xl text-gray-800">1</span>
								</div>

								<button onclick="app.nextPage()" class="text-gray-700 hover:text-blue-600 active:scale-90 transition-transform flex items-center justify-center w-10 h-10 rounded-full hover:bg-gray-100">
									<span class="material-symbols-outlined text-4xl">arrow_right</span>
								</button>
							</div>
						</div>
					</div>
				</div>

				<!-- MODAL EDITOR -->
                <div id="modal-create" class="hidden fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-4 overflow-y-auto">
                    <div id="editor-paper" class="bg-[#fdfbf7] shadow-2xl rounded-sm transform rotate-1 flex flex-col relative border border-gray-300 transition-all duration-300 max-h-[90vh] overflow-hidden min-h-0">
                         <div class="pin pin--red"></div>
						 <div class="bg-gray-100 p-3 border-b border-gray-300 flex justify-between items-center shadow-sm h-12 shrink-0">
							<h3 class="font-typewriter font-bold text-gray-700 uppercase tracking-widest text-sm" id="modal-title">Redactar</h3>
							<button onclick="app.closeModals()" class="text-gray-400 hover:text-red-600 transition-colors"><span class="material-symbols-outlined">close</span></button>
						 </div>
                         <div class="p-6 flex-grow min-h-0 overflow-hidden flex flex-col bg-[url('https://www.transparenttextures.com/patterns/lined-paper.png')]">
							<input type="hidden" id="edit-slot-idx"><input type="hidden" id="is-edit-mode" value="false">

                            <!-- TOOLBAR (Formato) -->
                            <div class="flex items-center justify-between gap-2 mb-3 shrink-0">
                                <div class="flex items-center gap-2">
                                    <button onmousedown="event.preventDefault(); app.formatText('bold')" class="px-3 py-1 bg-gray-800 text-white text-[10px] font-bold uppercase tracking-wider rounded border border-gray-900">Bold</button>
                                    <button onmousedown="event.preventDefault(); app.formatText('italic')" class="px-3 py-1 bg-gray-800 text-white text-[10px] font-bold uppercase tracking-wider rounded border border-gray-900">Italic</button>
                                    <button onmousedown="event.preventDefault(); app.formatText('center')" class="px-3 py-1 bg-gray-800 text-white text-[10px] font-bold uppercase tracking-wider rounded border border-gray-900">Centrar</button>
                                    <button onmousedown="event.preventDefault(); app.formatText('bigger')" class="px-3 py-1 bg-gray-800 text-white text-[10px] font-bold uppercase tracking-wider rounded border border-gray-900">A+</button>
                                    <button onmousedown="event.preventDefault(); app.formatText('smaller')" class="px-3 py-1 bg-gray-800 text-white text-[10px] font-bold uppercase tracking-wider rounded border border-gray-900">A-</button>
                                </div>
                                <span class="text-[10px] uppercase text-gray-500 font-bold tracking-widest">Imagen + Texto</span>
                            </div>

                            <!-- IMAGEN (URL) -->
                            <div id="editor-image-block" class="w-full mb-3 shrink-0">
                                <input id="inp-content-image" type="url" disabled readonly oninput="app.updateImagePreview(this.value)" class="w-full p-2 border border-gray-300 rounded font-typewriter text-xs focus:border-blue-500 outline-none" placeholder="URL de la imagen (opcional)...">
                                <div class="mt-2 w-full h-44 bg-gray-200 border-4 border-white shadow-md flex items-center justify-center overflow-hidden relative group">
                                    <img id="preview-img" class="hidden w-full h-full object-contain" alt="preview">
                                    <span id="preview-lbl" class="text-[10px] uppercase text-gray-400 font-bold group-hover:text-gray-500">Vista previa</span>
                                </div>
                            </div>

                            <!-- TEXTO (Rich) -->
                            <div class="flex-grow min-h-0 flex flex-col">
                                <div id="inp-content-rich" contenteditable="true" class="w-full flex-grow min-h-0 bg-transparent border border-gray-300 rounded p-3 font-hand text-lg md:text-xl text-gray-800 focus:outline-none overflow-y-auto leading-relaxed" aria-label="Contenido"></div>
                            </div>
						 </div>
						 <div class="p-3 border-t border-gray-300 bg-gray-50 flex justify-between items-center h-16 shrink-0">
							<div class="flex flex-col"><span class="text-[10px] uppercase text-gray-400 font-bold">Autor</span><span class="font-hand text-lg leading-none text-gray-900" id="lbl-author">Yo</span></div>
                            <button id="btn-publish" onclick="app.submitAd()" class="bg-gray-900 text-white px-8 py-2 font-hud uppercase tracking-wider hover:bg-black shadow-lg transform active:scale-95 transition-all text-sm border-2 border-transparent hover:border-gray-700">PUBLICAR</button>
						 </div>
					</div>
				</div>

				<!-- MODAL VIEW -->
                <div id="modal-view" class="hidden fixed inset-0 z-[80] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out" onclick="app.closeModals()">
                    <div id="image-zoom-overlay" class="hidden fixed inset-0 z-[90] bg-black/95 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out" onclick="event.stopPropagation(); app.closeImageZoom()">
                        <div class="relative pointer-events-auto" onclick="event.stopPropagation()">
                            <img id="image-zoom-img" src="" class="max-w-[95vw] max-h-[95vh] object-contain block" alt="zoom">
                            <button type="button" onclick="event.stopPropagation(); app.closeImageZoom()" class="absolute top-3 right-3 bg-gray-900/80 hover:bg-gray-900 text-white px-3 py-2 rounded-full font-bold text-xs flex items-center gap-1.5 border border-white/10">
                                <span class="material-symbols-outlined text-base">close</span>
                                CERRAR
                            </button>
                        </div>
                    </div>
					<div class="relative pointer-events-auto flex flex-col items-center gap-6" onclick="event.stopPropagation()">
						<div id="view-content-wrapper" class="relative bg-[#fdfbf7] shadow-2xl transition-transform duration-300"></div>
						<div class="flex gap-4">
							<button id="btn-edit" onclick="app.editCurrentAd()" class="bg-blue-600 hover:bg-blue-700 text-white px-8 py-2 rounded-full font-bold shadow-xl flex items-center gap-2 hidden hover:scale-105 transition-transform border border-blue-400"><span class="material-symbols-outlined text-sm">edit</span> REESCRIBIR</button>
							<button id="btn-delete" onclick="app.deleteCurrentAd()" class="bg-red-600 hover:bg-red-700 text-white px-8 py-2 rounded-full font-bold shadow-xl flex items-center gap-2 hidden hover:scale-105 transition-transform border border-red-400"><span class="material-symbols-outlined text-sm">delete</span> QUITAR</button>
						</div>
					</div>
				</div>

				<!-- TOAST -->
				<div id="toast" class="fixed top-10 right-10 z-[100] bg-white border-l-4 border-gray-800 shadow-2xl p-4 transform translate-x-[200%] transition-transform duration-300 flex items-center gap-3 min-w-[300px]">
					<div id="toast-icon-bg" class="p-2 rounded-full bg-gray-100"><span id="toast-icon" class="material-symbols-outlined text-gray-800">info</span></div>
					<div><h4 id="toast-title" class="font-bold text-xs font-hud uppercase tracking-wider">SISTEMA</h4><p id="toast-msg" class="text-xs text-gray-500 font-typewriter mt-1">...</p></div>
				</div>
			`;
    },

    renderBoard: () => {
        const role = CONFIG.roles[normalizeRole(state.role)] || CONFIG.roles.user;

        // Si el rol es solo lectura (denied), ocultar acciones de publicación
        const publishBtn = document.getElementById('btn-publish');
        if (publishBtn) publishBtn.classList.toggle('hidden', role.canPost === false);

        const locData = CONFIG.locations[state.location];
        const title = (state.board && state.board.label) ? String(state.board.label) : (locData && locData.name) ? locData.name : state.location;
        document.getElementById('board-title').innerText = title;
        const logoImg = document.getElementById('board-logo');
        const boardLogoFile = (state.board && state.board.data && typeof state.board.data.logoFile === 'string')
            ? state.board.data.logoFile.trim()
            : '';
        if (boardLogoFile) {
            logoImg.classList.remove('hidden');
            const url = `img/logos/${encodeURIComponent(boardLogoFile)}`;
            if (!logoImg.src.endsWith(url)) logoImg.src = url;
        } else {
            // Compat: si no hay logoFile, seguimos soportando logoQuery (y fallback por CONFIG.locations)
            const boardLogoQuery = (state.board && state.board.data && typeof state.board.data.logoQuery === 'string')
                ? state.board.data.logoQuery.trim()
                : '';
            const effectiveLogoQuery = boardLogoQuery || ((locData && locData.logoQuery) ? String(locData.logoQuery) : '');
            if (effectiveLogoQuery) {
                logoImg.classList.remove('hidden');
                const enc = encodeURIComponent(effectiveLogoQuery);
                if (!logoImg.src.includes(enc)) {
                    logoImg.src = `/image?query=${enc}&aspect=1:1`;
                }
            } else {
                logoImg.src = '';
                logoImg.classList.add('hidden');
            }
        }

        const ads = (state.ads && state.ads[state.location]) ? state.ads[state.location] : {};
        const totalPages = CONFIG.maxPages;
        if (state.page > totalPages) state.page = totalPages;
        document.getElementById('page-display').innerText = `${state.page}/${totalPages}`;

        document.getElementById('row-top').innerHTML = '';
        document.getElementById('slot-3-container').innerHTML = '';
        document.getElementById('slot-4-container').innerHTML = '';

        const startIdx = (state.page - 1) * CONFIG.pageSize;
        for (let i = 0; i < CONFIG.pageSize; i++) {
            const absIndex = startIdx + i;
            const adData = ads[absIndex];
            const isTop = i < 3;

            const container = document.createElement('div');
            container.className = "w-full h-full flex items-center justify-center";

            if (adData) {
                const rot = (Math.random() * 4 - 2).toFixed(1);
                            // pin (chinche) en vez de cinta
                const extraRot = !isTop ? `rotate(${Math.random() * 6 - 3}deg)` : '';
                const shapeClass = isTop ? 'sheet-a4-vertical' : 'sheet-a4-horizontal';

                const hasImage = !!(adData.imageUrl || adData.content);
                const model = adData.contentModel;
                const hasModelText = !isModelEmpty(model);
                const safePreviewHtml = modelToHtml(model);

                let inner = '';
                if (hasImage && !hasModelText) {
                    // solo imagen (server: imageUrl; legacy: content)
                    const src = adData.imageUrl || adData.content;
                    // Modo póster: si no hay texto, la imagen ocupa toda la hoja
                    inner = `<img src="${escapeAttr(src)}" class="w-full h-full object-cover block sepia-[0.1] contrast-105" alt="ad">`;
                } else if (hasImage && hasModelText) {
                    const src = adData.imageUrl || '';
                    inner = `
                        <div class="w-full h-full p-3 xs:p-4 overflow-hidden flex flex-col relative">
                            <div class="w-full overflow-hidden" style="flex: 0 0 55%;">
                                <img src="${escapeAttr(src)}" class="w-full h-full object-contain sepia-[0.1] contrast-105" alt="ad">
                            </div>
                            <div class="font-hand text-gray-800 text-[8px] leading-relaxed break-words flex-grow overflow-hidden mt-2">${safePreviewHtml}</div>
                            <span class="text-[8px] font-typewriter text-right mt-1 text-gray-500 uppercase border-t border-gray-300 pt-1 tracking-widest">${escapeHtml(adData.author || '')}</span>
                        </div>
                    `;
                } else if (hasModelText) {
                    inner = `
                        <div class="w-full h-full p-3 xs:p-4 overflow-hidden flex flex-col relative">
                            <div class="font-hand text-gray-800 text-[8px] leading-relaxed break-words flex-grow overflow-hidden">${safePreviewHtml}</div>
                            <span class="text-[8px] font-typewriter text-right mt-1 text-gray-500 uppercase border-t border-gray-300 pt-1 tracking-widest">${escapeHtml(adData.author || '')}</span>
                        </div>
                    `;
                } else {
                    // legacy: text
                    inner = `
                        <div class="w-full h-full p-3 xs:p-4 overflow-hidden flex flex-col relative">
                            <p class="font-hand text-gray-800 text-[8px] leading-relaxed whitespace-pre-wrap break-words flex-grow overflow-hidden">${escapeHtml(adData.content || '')}</p>
                            <span class="text-[8px] font-typewriter text-right mt-1 text-gray-500 uppercase border-t border-gray-300 pt-1 tracking-widest">${escapeHtml(adData.author || '')}</span>
                        </div>
                    `;
                }

                container.innerHTML = `
                            <div onclick="app.viewAd(${absIndex})" class="paper-base paper-interactive ${shapeClass} cursor-pointer flex-shrink-0 transition-transform" style="transform: rotate(${rot}deg) ${extraRot};">
                                <div class="pin ${randomPinVariant()}"></div>
							${inner}
						</div>
					`;
            } else {
                const shapeClass = isTop ? 'sheet-a4-vertical' : 'sheet-a4-horizontal';
                const label = isTop ? 'VERTICAL' : 'HORIZONTAL';
                const extraRot = !isTop ? `rotate(${Math.random() * 4 - 2}deg)` : '';

                if (role.canPost === false) {
                    // Solo lectura: no mostrar el botón de publicar (ni click)
                    container.innerHTML = `
                        <div class="${shapeClass} slot-empty rounded flex flex-col items-center justify-center flex-shrink-0 opacity-40 pointer-events-none" style="transform: ${extraRot}">
                        </div>
                    `;
                } else {
                    container.innerHTML = `
                        <div onclick="app.openCreate(${absIndex})" class="${shapeClass} slot-empty rounded flex flex-col items-center justify-center cursor-pointer group flex-shrink-0" style="transform: ${extraRot}">
                            <span class="material-symbols-outlined text-3xl text-white/40 group-hover:text-white transition-colors drop-shadow-lg">post_add</span>
                            <span class="text-[9px] font-hud uppercase tracking-widest text-white/60 mt-2 bg-black/40 px-2 py-0.5 rounded shadow-sm group-hover:bg-black/60 group-hover:text-white transition-colors">${label}</span>
                        </div>
                    `;
                }
            }

            if (i < 3) {
                document.getElementById('row-top').appendChild(container);
            } else if (i === 3) {
                document.getElementById('slot-3-container').appendChild(container);
            } else if (i === 4) {
                document.getElementById('slot-4-container').appendChild(container);
            }
        }
    },

    openCreate: (idx) => {
        const role = CONFIG.roles[normalizeRole(state.role)] || CONFIG.roles.user;
        if (role.canPost === false) {
            app.toast('Permisos', 'No tienes permisos para publicar.', 'error');
            return;
        }
        const visualPos = idx % 5;
        const isVertical = visualPos < 3;
        const modal = document.getElementById('modal-create');
        const paper = document.getElementById('editor-paper');
        modal.classList.remove('hidden');
        document.getElementById('modal-title').innerText = "REDACTAR NOTA";
        document.getElementById('edit-slot-idx').value = idx;
        document.getElementById('is-edit-mode').value = 'false';

        paper.className = "bg-[#fdfbf7] shadow-2xl rounded-sm transform rotate-1 flex flex-col relative border border-gray-300 transition-all duration-300 max-h-[90vh] overflow-hidden min-h-0";
        if (isVertical) {
            paper.classList.add('w-[450px]', 'aspect-[210/297]', 'max-h-[80vh]');
        } else {
            paper.classList.add('w-[800px]', 'aspect-[297/210]', 'max-w-[90vw]', 'max-h-[80vh]');
        }

		const imgInput = document.getElementById('inp-content-image');
        const imgBlock = document.getElementById('editor-image-block');
		const rich = document.getElementById('inp-content-rich');
		imgInput.value = '';
		rich.innerHTML = '';
		app.updateImagePreview('');
		document.getElementById('modal-create').dataset.type = 'mixed';

        const canUseImageInput = role.canImage || CONFIG.allowPreviewWithoutImagePermission;
        if (canUseImageInput) {
            if (imgBlock) imgBlock.classList.remove('hidden');
            imgInput.disabled = false;
            imgInput.readOnly = false;
            imgInput.placeholder = role.canImage
                ? 'URL de la imagen (opcional)...'
                : 'Vista previa de imagen (no publicable para este rol).';
        } else {
            // Solo texto: ocultamos por completo la sección de imagen
            if (imgBlock) imgBlock.classList.add('hidden');
            imgInput.disabled = true;
            imgInput.readOnly = true;
            imgInput.placeholder = 'Solo VIP puede publicar imágenes.';
            imgInput.value = '';
            app.updateImagePreview('');
        }
    },

    updateImagePreview: (url) => {
        const role = CONFIG.roles[normalizeRole(state.role)] || CONFIG.roles.user;
        if (!role.canImage && !CONFIG.allowPreviewWithoutImagePermission) {
            const img = document.getElementById('preview-img');
            const lbl = document.getElementById('preview-lbl');
            const inp = document.getElementById('inp-content-image');
            if (inp) inp.value = '';
            if (img) {
                img.src = '';
                img.classList.add('hidden');
            }
            if (lbl) lbl.classList.remove('hidden');
            return;
        }
        const img = document.getElementById('preview-img');
        const lbl = document.getElementById('preview-lbl');
        const clean = (url || '').trim();
        if (!clean) {
            img.src = '';
            img.classList.add('hidden');
            lbl.classList.remove('hidden');
            return;
        }
        img.src = clean;
        img.classList.remove('hidden');
        lbl.classList.add('hidden');
    },

    formatText: (action) => {
        const editor = document.getElementById('inp-content-rich');
        if (!editor) return;
        editor.focus();

        if (action === 'bold') {
            document.execCommand('bold');
            return;
        }
        if (action === 'italic') {
            document.execCommand('italic');
            return;
        }
        if (action === 'center') {
            // Toggle: si ya está centrado (en un mismo span), lo quitamos.
            const span = app.getSelectionSharedSpan();
            if (span && /text-align\s*:\s*center/i.test(String(span.getAttribute('style') || ''))) {
                app.removeSpanStyleProps(span, ['text-align', 'display', 'width']);
            } else {
                // Centrar SOLO la selección (no todo el bloque)
                app.wrapSelectionWithSpanStyle('display: inline-block; width: 100%; text-align: center;');
            }
            return;
        }
        if (action === 'bigger') {
            app.adjustSelectionFontSize(+1);
            return;
        }
        if (action === 'smaller') {
            app.adjustSelectionFontSize(-1);
            return;
        }
    },

    getSelectionRangeInEditor: () => {
        const editor = document.getElementById('inp-content-rich');
        const sel = window.getSelection();
        if (!editor || !sel || sel.rangeCount === 0) return null;
        const range = sel.getRangeAt(0);
        if (range.collapsed) return null;
        if (!editor.contains(range.commonAncestorContainer)) return null;
        return range;
    },

    getSelectionSharedSpan: () => {
        const editor = document.getElementById('inp-content-rich');
        const range = app.getSelectionRangeInEditor();
        if (!editor || !range) return null;

        const findSpan = (node) => {
            let cur = node && node.nodeType === 3 ? node.parentElement : node;
            while (cur && cur !== editor) {
                if (cur.nodeType === 1 && String(cur.tagName || '').toUpperCase() === 'SPAN') return cur;
                cur = cur.parentElement;
            }
            return null;
        };

        const startSpan = findSpan(range.startContainer);
        const endSpan = findSpan(range.endContainer);
        if (startSpan && endSpan && startSpan === endSpan) return startSpan;
        return null;
    },

    removeSpanStyleProps: (span, props) => {
        if (!span || span.nodeType !== 1) return;
        const raw = String(span.getAttribute('style') || '');
        if (!raw) return;

        const removeSet = new Set((props || []).map(p => String(p || '').trim().toLowerCase()).filter(Boolean));
        const kept = [];
        raw.split(';').forEach((chunk) => {
            const parts = chunk.split(':');
            if (parts.length < 2) return;
            const prop = parts[0].trim().toLowerCase();
            const val = parts.slice(1).join(':').trim();
            if (!prop || !val) return;
            if (removeSet.has(prop)) return;
            kept.push(`${prop}: ${val}`);
        });

        if (kept.length) {
            span.setAttribute('style', kept.join('; '));
            return;
        }

        span.removeAttribute('style');
        // Si el span no tiene más atributos, lo “desenvolvemos”.
        if ((span.attributes?.length || 0) === 0) {
            const parent = span.parentNode;
            if (!parent) return;
            while (span.firstChild) parent.insertBefore(span.firstChild, span);
            parent.removeChild(span);
        }
    },

    adjustSelectionFontSize: (delta) => {
        const editor = document.getElementById('inp-content-rich');
        const range = app.getSelectionRangeInEditor();
        if (!editor || !range) return;

        const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

        const span = app.getSelectionSharedSpan();
        if (span) {
            const style = String(span.getAttribute('style') || '');
            let current = 1;
            if (/font-size\s*:\s*2em/i.test(style)) current = 3;
            else if (/font-size\s*:\s*1\.5em/i.test(style)) current = 2;

            const next = clamp(current + (Number(delta) || 0), 1, 3);
            if (next === current) return;

            if (next === 1) {
                app.removeSpanStyleProps(span, ['font-size']);
                return;
            }

            const kept = [];
            style.split(';').forEach((chunk) => {
                const parts = chunk.split(':');
                if (parts.length < 2) return;
                const prop = parts[0].trim().toLowerCase();
                const val = parts.slice(1).join(':').trim();
                if (!prop || !val) return;
                if (prop === 'font-size') return;
                kept.push(`${prop}: ${val}`);
            });
            kept.push(`font-size: ${next === 3 ? '2em' : '1.5em'}`);
            span.setAttribute('style', kept.join('; '));
            return;
        }

        // Si no hay span compartido, aplicamos wrapper (en decremento desde normal, no hacemos nada).
        if ((Number(delta) || 0) < 0) return;
        app.wrapSelectionWithSpanStyle('font-size: 1.5em;');
    },

    wrapSelectionWithSpanStyle: (styleText) => {
        const editor = document.getElementById('inp-content-rich');
        const sel = window.getSelection();
        if (!editor || !sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        if (range.collapsed) return;
        if (!editor.contains(range.commonAncestorContainer)) return;

        const span = document.createElement('span');
        span.setAttribute('style', styleText);
        try {
            range.surroundContents(span);
        } catch {
            const contents = range.extractContents();
            span.appendChild(contents);
            range.insertNode(span);
        }
        sel.removeAllRanges();
        const after = document.createRange();
        after.selectNodeContents(span);
        after.collapse(false);
        sel.addRange(after);
    },

    submitAd: () => {
        const role = CONFIG.roles[normalizeRole(state.role)] || CONFIG.roles.user;
        if (role.canPost === false) {
            return app.toast('Permisos', 'No tienes permisos para publicar.', 'error');
        }
        const idx = parseInt(document.getElementById('edit-slot-idx').value);
        const imageUrl = normalizeImageUrl(document.getElementById('inp-content-image').value || '');
        const rawRich = document.getElementById('inp-content-rich').innerHTML || '';
        const contentModel = editorHtmlToContentModel(rawRich);

        const hasText = !isModelEmpty(contentModel);
        const hasImage = !!imageUrl;
        if (!hasText && !hasImage) return app.toast('Error', 'El papel está en blanco.', 'error');

        if (hasImage && !role.canImage) {
            return app.toast('Error', 'Solo VIP puede publicar imágenes.', 'error');
        }

        // Server authoritative: no guardamos HTML; enviamos modelo estructurado
        (async () => {
            const resp = await nuiPost('publish', {
                boardId: state.location,
                index: idx,
                imageUrl: hasImage ? imageUrl : null,
                tags: [],
                contentModel
            });

            if (!resp?.ok) {
                app.toast('Error', resp?.error || 'No se pudo publicar.', 'error');
                return;
            }

            if (resp?.ad) {
                app.upsertServerAd(resp.ad.boardId || state.location, resp.ad.index ?? idx, resp.ad);
            }
            app.closeModals();
            app.renderBoard();
            app.toast('Publicado', 'Nota fijada en el corcho.', 'success');
        })();
    },

    viewAd: (idx) => {
        state.viewingAdIndex = idx;
        const ad = state.ads[state.location][idx];
        const modal = document.getElementById('modal-view');
        const wrapper = document.getElementById('view-content-wrapper');
        const visualPos = idx % 5;
        const isTop = visualPos < 3;

        const hasImage = !!(ad.imageUrl || ad.content);
        const hasModelText = !isModelEmpty(ad.contentModel);

        const dims = isTop
            ? 'h-[85vh] max-h-[70vh] max-w-[90vw] aspect-[210/297]'
            : 'w-[60vw] max-w-[80vw] max-h-[75vh] aspect-[297/210]';

        if (hasImage && !hasModelText) {
            const src = ad.imageUrl || ad.content;
            // Modo póster: la imagen llena la hoja si no hay texto
            wrapper.className = `relative bg-[#fdfbf7] shadow-2xl ${dims} overflow-hidden`;
            wrapper.innerHTML = `
                <div class="pin pin--red"></div>
                <img src="${escapeAttr(src)}" class="w-full h-full object-cover block" alt="poster">
            `;
        } else {
            if (hasImage && hasModelText) {
                const safeHtml = modelToHtml(ad.contentModel);
                wrapper.className = `relative bg-[#fdfbf7] shadow-2xl p-6 md:p-8 ${dims} min-h-0 overflow-hidden flex flex-col gap-4 bg-[url('https://www.transparenttextures.com/patterns/cream-paper.png')]`;
                wrapper.innerHTML = `
                    <div class="pin pin--red"></div>
                    <div class="w-full border-4 border-white shadow-md bg-black/5 overflow-hidden relative" style="flex: 0 0 45%;">
                        <button type="button" data-zoom-src="${escapeAttr(ad.imageUrl || '')}" onclick="app.openImageZoom(this.dataset.zoomSrc)" class="absolute top-2 right-2 z-10 bg-gray-900/80 hover:bg-gray-900 text-white px-3 py-2 rounded-full font-bold text-xs flex items-center gap-1.5 border border-white/10">
                            <span class="material-symbols-outlined text-base">zoom_in</span>
                            ZOOM
                        </button>
                        <img src="${escapeAttr(ad.imageUrl || '')}" onclick="app.openImageZoom('${escapeAttr(ad.imageUrl || '')}')" class="w-full h-full object-contain block cursor-zoom-in" alt="imagen">
                    </div>
                    <div class="flex-grow min-h-0 overflow-y-auto custom-scroll pr-2 font-hand text-sm xs:text-base text-gray-900 leading-relaxed">${safeHtml}</div>
                    <div class="pt-3 border-t border-gray-400 text-right"><span class="font-typewriter text-xs text-gray-500 uppercase tracking-widest">Firmado: ${escapeHtml(ad.author || '')}</span></div>
                `;
            } else if (hasModelText) {
                const safeHtml = modelToHtml(ad.contentModel);
                wrapper.className = `relative bg-[#fdfbf7] shadow-2xl p-6 md:p-8 ${dims} min-h-0 overflow-hidden flex flex-col bg-[url('https://www.transparenttextures.com/patterns/cream-paper.png')]`;
                wrapper.innerHTML = `<div class="pin pin--red"></div><h2 class="font-marker text-2xl md:text-3xl text-gray-800 mb-4 border-b-2 border-gray-800 pb-2 text-center uppercase">AVISO</h2><div class="flex-grow min-h-0 overflow-y-auto custom-scroll pr-2 font-hand text-sm xs:text-base text-gray-900 leading-relaxed">${safeHtml}</div><div class="mt-4 pt-3 border-t border-gray-400 text-right"><span class="font-typewriter text-xs text-gray-500 uppercase tracking-widest">Firmado: ${escapeHtml(ad.author || '')}</span></div>`;
            } else {
                wrapper.className = `relative bg-[#fdfbf7] shadow-2xl p-6 md:p-8 ${dims} min-h-0 overflow-hidden flex flex-col bg-[url('https://www.transparenttextures.com/patterns/cream-paper.png')]`;
                wrapper.innerHTML = `<div class="pin pin--red"></div><h2 class="font-marker text-2xl md:text-3xl text-gray-800 mb-4 border-b-2 border-gray-800 pb-2 text-center uppercase">AVISO</h2><div class="flex-grow min-h-0 overflow-y-auto custom-scroll pr-2"><p class="font-hand text-sm xs:text-base text-gray-900 leading-relaxed whitespace-pre-wrap break-words">${escapeHtml(ad.content || '')}</p></div><div class="mt-4 pt-3 border-t border-gray-400 text-right"><span class="font-typewriter text-xs text-gray-500 uppercase tracking-widest">Firmado: ${escapeHtml(ad.author || '')}</span></div>`;
            }
        }

        const role = CONFIG.roles[normalizeRole(state.role)] || CONFIG.roles.user;
        const btnEdit = document.getElementById('btn-edit');
        const btnDel = document.getElementById('btn-delete');
        const isOwner = state.serverId != null && Number(ad.ownerSrc) === Number(state.serverId);
        // Denegado: solo VER (sin editar/borrar aunque sea owner)
        const canMod = role.canPost !== false && (role.canEditAny || isOwner);
        if (canMod) {
            btnEdit.classList.remove('hidden');
            btnDel.classList.remove('hidden');
        } else {
            btnEdit.classList.add('hidden');
            btnDel.classList.add('hidden');
        }
        modal.classList.remove('hidden');
    },

    openImageZoom: (src) => {
        const overlay = document.getElementById('image-zoom-overlay');
        const img = document.getElementById('image-zoom-img');
        if (!overlay || !img) return;
        const s = String(src || '').trim();
        if (!s) return;
        img.src = s;
        overlay.classList.remove('hidden');
    },

    closeImageZoom: () => {
        const overlay = document.getElementById('image-zoom-overlay');
        const img = document.getElementById('image-zoom-img');
        if (img) img.src = '';
        if (overlay) overlay.classList.add('hidden');
    },

    editCurrentAd: () => {
        const role = CONFIG.roles[normalizeRole(state.role)] || CONFIG.roles.user;
        if (role.canPost === false) {
            app.toast('Permisos', 'No tienes permisos para editar.', 'error');
            return;
        }
        const idx = state.viewingAdIndex;
        const ad = state.ads[state.location][idx];
        app.openCreate(idx);
        document.getElementById('modal-title').innerText = "EDITAR";
        document.getElementById('is-edit-mode').value = 'true';
        const imgInput = document.getElementById('inp-content-image');
        const rich = document.getElementById('inp-content-rich');
        imgInput.value = '';
        rich.innerHTML = '';

        // Si no puede usar imágenes, no reinsertamos/mostramos la URL aunque exista en el anuncio.
        if (role.canImage) {
            imgInput.value = ad.imageUrl || ad.content || '';
            app.updateImagePreview(imgInput.value);
        } else {
            imgInput.value = '';
            app.updateImagePreview('');
        }

        if (ad.contentModel) {
            rich.innerHTML = modelToHtml(ad.contentModel);
        } else {
            // Legacy: texto plano
            rich.textContent = ad.content || '';
        }
        document.getElementById('modal-view').classList.add('hidden');
    },

    deleteCurrentAd: () => {
        const role = CONFIG.roles[normalizeRole(state.role)] || CONFIG.roles.user;
        if (role.canPost === false) {
            app.toast('Permisos', 'No tienes permisos para borrar.', 'error');
            return;
        }
        if (state.viewingAdIndex !== null) {
            const idx = state.viewingAdIndex;
            (async () => {
                const resp = await nuiPost('delete', { boardId: state.location, index: idx });
                if (!resp?.ok) {
                    app.toast('Error', resp?.error || 'No se pudo borrar.', 'error');
                    return;
                }
                delete state.ads[state.location][idx];
                app.closeModals();
                app.renderBoard();
                app.toast('Papelera', 'Nota retirada.', 'success');
            })();
        }
    },

    closeModals: () => {
        document.getElementById('modal-create').classList.add('hidden');
        document.getElementById('modal-view').classList.add('hidden');
        app.closeImageZoom();
    },
    setRole: (r) => {
        state.role = r;
        app.toast('Rol', r, 'success');
    },
    setLocation: (l) => {
        state.location = l;
        state.page = 1;
        app.toast('Ubicación', l, 'success');
    },
    nextPage: () => {
        const max = CONFIG.maxPages;
        if (state.page < max) {
            state.page++;
            app.renderBoard();
        }
    },
    prevPage: () => {
        if (state.page > 1) {
            state.page--;
            app.renderBoard();
        }
    },
    toast: (t, m, type) => {
        const el = document.getElementById('toast');
        document.getElementById('toast-title').innerText = t;
        document.getElementById('toast-msg').innerText = m;
        document.getElementById('toast-icon-bg').className = type === 'error' ? 'p-2 rounded-full bg-red-100' : 'p-2 rounded-full bg-green-100';
        document.getElementById('toast-icon').className = type === 'error' ? 'material-symbols-outlined text-red-800' : 'material-symbols-outlined text-green-800';
        document.getElementById('toast-icon').innerText = type === 'error' ? 'warning' : 'check_circle';
        el.className = `fixed top-10 right-10 z-[100] bg-white border-l-4 ${type === 'error' ? 'border-red-600' : 'border-green-600'} shadow-xl p-4 transform transition-transform duration-300 flex items-center gap-3 min-w-[280px]`;
        el.classList.remove('translate-x-[200%]');
        setTimeout(() => el.classList.add('translate-x-[200%]'), 3000);
    }
    ,

    adminToggle: (show, payload) => {
        ensureAdminPanel();
        state.adminOpen = !!show;

        const overlay = document.getElementById('admin-root');
        if (overlay) {
            if (show) overlay.classList.remove('hidden');
            else overlay.classList.add('hidden');
        }

        const container = document.getElementById('admin-app-container');
        if (!container) return;

        if (show) {
            // si la UI principal está abierta, la cerramos para evitar overlays dobles
            if (state.isOpen) {
                state.isOpen = false;
                const container = document.getElementById('ui-container');
                if (container) container.innerHTML = '';
            }

            state.adminBoards = Array.isArray(payload?.boards) ? payload.boards : [];
            state.adminPlayers = Array.isArray(payload?.players) ? payload.players : [];
            state.adminJobRestrictions = Array.isArray(payload?.jobRestrictions) ? payload.jobRestrictions : [];

            container.classList.add('visible');
            app.adminSwitchTab('boards');
            renderAdminBoards();
            renderAdminPlayers(document.getElementById('admin-player-search')?.value || '');
        } else {
            container.classList.remove('visible');
            state.adminPlayers = [];
            state.adminBoards = [];
            state.adminJobRestrictions = [];
        }
    },
    adminClose: () => {
        if (!state.adminOpen) return;
        (async () => {
            await nuiPost('adminClose', { ts: Date.now() });
            state.adminOpen = false;
            const container = document.getElementById('admin-app-container');
            if (container) container.classList.remove('visible');

            const overlay = document.getElementById('admin-root');
            if (overlay) overlay.classList.add('hidden');
        })();
    },
    adminSwitchTab: (tabName) => {
        const tabBoards = document.getElementById('admin-tab-boards');
        const tabPlayers = document.getElementById('admin-tab-players');
        const btnBoards = document.getElementById('admin-tab-btn-boards');
        const btnPlayers = document.getElementById('admin-tab-btn-players');
        if (!tabBoards || !tabPlayers || !btnBoards || !btnPlayers) return;

        const inactiveClass = 'px-6 py-2 rounded-md text-sm font-bold transition-all duration-200 text-radahn-muted hover:text-white hover:bg-gray-800 flex items-center gap-2';
        const activeClass = 'px-6 py-2 rounded-md text-sm font-bold transition-all duration-200 bg-radahn-accent text-white shadow-lg flex items-center gap-2';

        btnBoards.className = inactiveClass;
        btnPlayers.className = inactiveClass;
        tabBoards.classList.remove('active');
        tabPlayers.classList.remove('active');

        if (tabName === 'players') {
            tabPlayers.classList.add('active');
            btnPlayers.className = activeClass;
        } else {
            tabBoards.classList.add('active');
            btnBoards.className = activeClass;
        }
    },
    adminFilterPlayers: () => {
        if (!state.adminOpen) return;
        const term = document.getElementById('admin-player-search')?.value || '';
        renderAdminPlayers(term);
    },
    adminRefresh: () => {
        if (!state.adminOpen) return;
        if (state.adminRefreshing) return;
        (async () => {
            state.adminRefreshing = true;

            const btnBoards = document.getElementById('admin-btn-refresh-boards');
            const btnPlayers = document.getElementById('admin-btn-refresh-players');

            const setLoading = (btn, label) => {
                if (!btn) return;
                if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
                if (!btn.dataset.origClass) btn.dataset.origClass = btn.className;
                btn.disabled = true;
                btn.className = btn.dataset.origClass + ' opacity-70 cursor-not-allowed';
                btn.innerHTML = `<span class="material-symbols-outlined text-lg animate-spin">progress_activity</span> ${label}`;
            };

            const restore = (btn) => {
                if (!btn) return;
                btn.disabled = false;
                if (btn.dataset.origClass) btn.className = btn.dataset.origClass;
                if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
            };

            setLoading(btnBoards, 'CARGANDO...');
            if (btnPlayers) {
                // Botón de jugadores no siempre tiene gap/flex, así que solo cambiamos contenido y deshabilitamos.
                if (!btnPlayers.dataset.origHtml) btnPlayers.dataset.origHtml = btnPlayers.innerHTML;
                if (!btnPlayers.dataset.origClass) btnPlayers.dataset.origClass = btnPlayers.className;
                btnPlayers.disabled = true;
                btnPlayers.className = btnPlayers.dataset.origClass + ' opacity-70 cursor-not-allowed';
                btnPlayers.innerHTML = '<span class="material-symbols-outlined text-base animate-spin align-middle">progress_activity</span> Cargando...';
            }

            const resp = await nuiPost('adminRequestState', { ts: Date.now() });
            if (!resp?.ok) {
                restore(btnBoards);
                restore(btnPlayers);
                state.adminRefreshing = false;
                app.toast('Error', resp?.error || 'No se pudo actualizar.', 'error');
                return;
            }
            state.adminBoards = Array.isArray(resp?.boards) ? resp.boards : [];
            state.adminPlayers = Array.isArray(resp?.players) ? resp.players : [];
            state.adminJobRestrictions = Array.isArray(resp?.jobRestrictions) ? resp.jobRestrictions : (state.adminJobRestrictions || []);
            renderAdminBoards();
            renderAdminPlayers(document.getElementById('admin-player-search')?.value || '');

            restore(btnBoards);
            restore(btnPlayers);
            state.adminRefreshing = false;
            app.toast('Actualizado', 'Datos actualizados.', 'success');
        })();
    },
    adminSetPermission: (identifier, permission) => {
        const id = String(identifier || '').trim();
        if (!id) return;
        const perm = String(permission || 'allowed');
        (async () => {
            const resp = await nuiPost('adminUpdatePermission', { identifier: id, permission: perm });
            if (!resp?.ok) {
                app.toast('Error', resp?.error || 'No se pudo actualizar.', 'error');
                return;
            }
            const idx = (state.adminPlayers || []).findIndex(p => String(p?.identifier || '').toLowerCase() === id.toLowerCase());
            if (idx >= 0) state.adminPlayers[idx].permission = perm;
            renderAdminPlayers(document.getElementById('admin-player-search')?.value || '');
            app.toast('Permisos', 'Actualizado.', 'success');
        })();
    },

    adminOpenCreateModal: () => {
        const modal = document.getElementById('admin-modal-create');
        const content = document.getElementById('admin-modal-content');
        if (!modal || !content) return;
        modal.classList.remove('pointer-events-none', 'opacity-0');
        content.classList.remove('scale-95');
        content.classList.add('scale-100');
        const name = document.getElementById('admin-input-board-name');
        const prop = document.getElementById('admin-input-board-prop');
        const jobSel = document.getElementById('admin-input-board-job');
        const logo = document.getElementById('admin-input-board-logo');
        if (name) name.value = '';
        if (prop) prop.value = 'prop_cork_board';

        if (jobSel) {
            const items = Array.isArray(state.adminJobRestrictions) ? state.adminJobRestrictions : [];
            const options = [];
            const seen = new Set();
            // Siempre incluir "all"
            options.push('<option value="all">Todos</option>');
            seen.add('all');
            for (const it of items) {
                const job = String(it?.job || '').trim().toLowerCase();
                if (!job || seen.has(job)) continue;
                seen.add(job);
                const label = String(it?.label || job).trim() || job;
                options.push(`<option value="${escapeAttr(job)}">${escapeHtml(label)}</option>`);
            }
            jobSel.innerHTML = options.join('');
            jobSel.value = 'all';
        }

        if (logo) {
            logo.innerHTML = '<option value="">Sin logo</option>';
            logo.value = '';
            logo.disabled = false;
        }

        // Cargar lista desde web/img/logos (vía server) y poblar el select.
        if (logo && !logo.dataset.loading) {
            logo.dataset.loading = '1';
            (async () => {
                const resp = await nuiPost('adminListLogos', { ts: Date.now() });
                const options = ['<option value="">Sin logo</option>'];

                // Formato nuevo: { logos: [{label,file}] }
                // Formato viejo: { files: ['a.png'] }
                const logos = Array.isArray(resp?.logos)
                    ? resp.logos
                    : (Array.isArray(resp?.files) ? resp.files.map(f => ({ file: String(f || ''), label: '' })) : []);

                for (const it of logos) {
                    const file = String(it?.file || '').trim();
                    if (!file) continue;
                    const label = String(it?.label || '').trim() || prettyLogoLabel(file);
                    options.push(`<option value="${escapeAttr(file)}">${escapeHtml(label)}</option>`);
                }
                logo.innerHTML = options.join('');
                logo.dataset.loading = '';

                // Aplica estado inicial (job=all)
                app.adminOnJobRestrictionChange();
            })();
        }
    },

    adminOnJobRestrictionChange: () => {
        const jobSel = document.getElementById('admin-input-board-job');
        const logoSel = document.getElementById('admin-input-board-logo');
        if (!jobSel || !logoSel) return;

        const job = String(jobSel.value || 'all').trim().toLowerCase();
        if (job === 'all') {
            logoSel.disabled = false;
            return;
        }

        const items = Array.isArray(state.adminJobRestrictions) ? state.adminJobRestrictions : [];
        const match = items.find(it => String(it?.job || '').trim().toLowerCase() === job);
        const logoFile = String(match?.logoFile || '').trim();
        if (logoFile) {
            // Asegurar opción presente
            const exists = Array.from(logoSel.options || []).some(o => String(o.value) === logoFile);
            if (!exists) {
                const lbl = String(match?.label || logoFile).trim() || prettyLogoLabel(logoFile);
                const opt = document.createElement('option');
                opt.value = logoFile;
                opt.textContent = lbl;
                logoSel.appendChild(opt);
            }
            logoSel.value = logoFile;
            logoSel.disabled = true;
        } else {
            // Si no hay logo en config, no bloqueamos el selector.
            logoSel.disabled = false;
        }
    },
    adminCloseCreateModal: () => {
        const modal = document.getElementById('admin-modal-create');
        const content = document.getElementById('admin-modal-content');
        if (!modal || !content) return;
        modal.classList.add('opacity-0', 'pointer-events-none');
        content.classList.remove('scale-100');
        content.classList.add('scale-95');
    },
    adminSubmitCreateBoard: () => {
        const name = (document.getElementById('admin-input-board-name')?.value || '').trim();
        const prop = (document.getElementById('admin-input-board-prop')?.value || '').trim();
        const restrictJob = String(document.getElementById('admin-input-board-job')?.value || 'all').trim();
        const logoFile = (document.getElementById('admin-input-board-logo')?.value || '').trim();
        if (!name) return app.toast('Error', 'Nombre requerido.', 'error');
        (async () => {
            const resp = await nuiPost('adminCreateBoard', { name, prop, logoFile, restrictJob });
            if (!resp?.ok) {
                app.toast('Error', resp?.error || 'No se pudo crear.', 'error');
                return;
            }
            if (Array.isArray(resp?.boards)) state.adminBoards = resp.boards;
            else if (resp?.board) state.adminBoards = [...(state.adminBoards || []), resp.board];
            renderAdminBoards();
            app.adminCloseCreateModal();

			// Iniciar colocación del tablón (como antes): se guardará en BD al confirmar.
			const boardId = String(resp?.board?.id || '').trim();
			const model = String(resp?.board?.data?.model || prop || '').trim();
			if (boardId) {
				await nuiPost('adminBeginPlacement', { boardId, model });
			}

			app.toast('Tablón', 'Creado. Colócalo con SPACE.', 'success');
        })();
    },
    adminDeleteBoard: (boardId) => {
        const id = String(boardId || '').trim();
        if (!id) return;
        (async () => {
            const resp = await nuiPost('adminDeleteBoard', { boardId: id });
            if (!resp?.ok) {
                app.toast('Error', resp?.error || 'No se pudo borrar.', 'error');
                return;
            }
            state.adminBoards = Array.isArray(resp?.boards) ? resp.boards : [];
            renderAdminBoards();
            app.toast('Tablón', 'Eliminado.', 'success');
        })();
    }
    ,
    adminGoToBoard: (boardId, el) => {
        const id = String(boardId || '').trim();
        if (!id) return;
        const x = Number(el?.dataset?.x);
        const y = Number(el?.dataset?.y);
        const z = Number(el?.dataset?.z);
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return app.toast('Info', 'Este tablón no tiene ubicación.', 'error');
        }
        (async () => {
            const resp = await nuiPost('adminGoToBoard', { boardId: id, coords: { x, y, z } });
            if (!resp?.ok) {
                app.toast('Error', resp?.error || 'No se pudo marcar.', 'error');
                return;
            }
            app.toast('GPS', 'Marcado en el mapa.', 'success');
        })();
    }
};

// Importante: los onclick="app.*" usan el global (window), no el scope de const.
window.app = app;
window.CONFIG = CONFIG;
window.state = state;

// CLIENT -> NUI
window.addEventListener('message', (event) => {
    const msg = event.data || {};
    if (msg.action === 'toggle') {
        console.log('[CLIENT->NUI] toggle', msg);
        if (msg.payload?.location) state.location = msg.payload.location;
        if (msg.payload?.serverId != null) state.serverId = msg.payload.serverId;

        // Cerrar inmediatamente
        if (!msg.show) {
            app.toggleUI(false);
            return;
        }

        // Siempre pedimos el estado al servidor ANTES de renderizar,
        // para no mostrar (ni permitir click) de slots de publicación a denegados.
        (async () => {
            const st = await nuiPost('requestState', { boardId: state.location, ts: Date.now() });
            console.log('[CLIENT STATE]', st);
            if (st && st.ok === false) {
                app.toast('Error', st.error || 'No se pudo abrir.', 'error');
                app.toggleUI(false);
                return;
            }

            state.role = normalizeRole(st?.role || msg.payload?.role);
            if (st?.location) state.location = st.location;
            if (st?.board) state.board = st.board;
            if (st?.ads) state.ads = st.ads;

            // Evita crash al renderizar antes de recibir requestState
            if (state.location && !state.ads[state.location]) state.ads[state.location] = {};

            app.toggleUI(true);
        })();
    }

    if (msg.action === 'adminToggle') {
        console.log('[CLIENT->NUI] adminToggle', msg);
        app.adminToggle(!!msg.show, msg.payload || {});
    }

    if (msg.action === 'slotUpdate') {
        const p = msg.payload || {};
        const boardId = p.boardId;
        const index = Number(p.index);
        if (!boardId || Number.isNaN(index)) return;
        if (!state.ads[boardId]) state.ads[boardId] = {};
        if (p.delete) delete state.ads[boardId][index];
        else if (p.ad) state.ads[boardId][index] = p.ad;
        if (state.isOpen && state.location === boardId) app.renderBoard();
    }
});

// Handshake: avisa al cliente que la NUI cargó
document.addEventListener('DOMContentLoaded', async () => {
    const isStandaloneBrowser = (typeof GetParentResourceName !== 'function');

    if (!isStandaloneBrowser) {
        await nuiPost('ready', { ts: Date.now(), version: 1 });
    }
    // No pedimos requestState aquí: si no existe el boardId por defecto
    // (ej. 'police' cuando no hay placeholders), el server devolverá 'boardId inválido'.
    // El estado real se solicita al abrir (msg.action === 'toggle' con show=true).

    if (CONFIG.standalonePreview && isStandaloneBrowser) {
        state.role = 'vip';
        state.location = 'police';
        state.board = {
            id: 'police',
            label: 'TABLÓN LSPD (PREVIEW)',
            data: { logoFile: '' }
        };
        if (!state.ads[state.location]) state.ads[state.location] = {};

        state.ads[state.location][0] = {
            boardId: state.location,
            index: 0,
            author: 'Sistema',
            imageUrl: 'https://images.unsplash.com/photo-1520209759809-a9bcb6cb3241?auto=format&fit=crop&w=900&q=70',
            contentModel: {
                v: 1,
                blocks: [
                    {
                        runs: [
                            { text: 'Vista previa activa en navegador.', b: true, i: false, sz: 2, a: 'center' },
                            { text: '\nAquí puedes probar imagen + texto sin abrir FiveM.', b: false, i: false, sz: 1, a: null }
                        ]
                    }
                ]
            }
        };

        app.toggleUI(true);
        app.toast('Preview', 'Modo navegador activado.', 'success');
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (state.adminOpen) {
        app.adminClose();
        return;
    }
    if (state.isOpen) {
        if (
            !document.getElementById('modal-create').classList.contains('hidden')
            || !document.getElementById('modal-view').classList.contains('hidden')
        ) {
            app.closeModals();
        } else {
            app.requestClose();
        }
    }
});

app.init();
