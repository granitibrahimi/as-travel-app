<script setup>
// / — the customer requests the user can see (an agent: every New request
// nobody has taken plus the ones assigned to or created by them;
// simpleTasks.listAll: everyone's). Active (on the board) by default;
// "Follow-ups" is the user's own work, overdue first, then due today, then
// customer replies; "Completed" holds Won, Lost and Resolved. Spam is a flag
// shown on the row. Search by customer or #id.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import ErrorBox from '../components/ErrorBox.vue';
import Icon from '../components/Icon';
import Loading from '../components/Loading.vue';
import Shell from '../components/Shell.vue';
import StatusPill from '../components/StatusPill.vue';
import { api, query } from '../lib/api';
import { destinationNames, dueText } from '../lib/format';
import { canListRequests, memory, render, restoreScroll, state } from '../store';

const props = defineProps({ params: Array, path: String, tab: String });
const key = props.path;
const shell = ref(null);
const saved = memory.get(key) ?? {};
const allowed = canListRequests();
const STATUSES = [
    ['active', 'Active'],
    ['followups', 'Follow-ups'],
    ['finished', 'Completed'],
    ['', 'All'],
];
const SECTIONS = [
    ['overdue', 'Overdue'],
    ['today', 'Due today'],
    ['replies', 'Customer replied'],
];

const status = ref(saved.status ?? 'active');
const search = ref(saved.search ?? '');
const items = shallowRef(null);
/** Follow-ups: { overdue, today, replies } lists of cards. */
const followUps = shallowRef(null);
const total = ref(0);
const page = ref(0);
const lastPage = ref(1);
const error = shallowRef(null);
const busy = ref(false);
let searchTimer = null;
let loadToken = 0;

const remember = () => memory.set(key, { ...(memory.get(key) ?? {}), status: status.value, search: search.value });

const params = computed(() => ({
    status: status.value,
    q: search.value.trim(),
}));

async function load({ more = false } = {}) {
    const token = ++loadToken;
    busy.value = true;
    if (status.value === 'followups') {
        try {
            const data = await api('/simple-tasks/follow-ups');
            if (token !== loadToken) return;
            const q = search.value.trim().toLowerCase();
            const match = (r) => !q || String(r.id) === q.replace('#', '') || `${r.customer_name} ${r.customer_contact ?? ''}`.toLowerCase().includes(q);
            followUps.value = Object.fromEntries(SECTIONS.map(([k]) => [k, (data[k] ?? []).filter(match)]));
            items.value = SECTIONS.flatMap(([k]) => followUps.value[k]);
            total.value = items.value.length;
            page.value = 1;
            lastPage.value = 1;
            error.value = null;
        } catch (e) {
            if (token === loadToken) error.value = e;
        } finally {
            if (token === loadToken) busy.value = false;
        }
        return;
    }
    const next = more ? page.value + 1 : 1;
    // Coming back to the list: load as many pages as were open, so the scroll lands on the same row.
    const perPage = !more && saved.pages > 1 ? Math.min(25 * saved.pages, 100) : 25;
    try {
        const data = await api(`/simple-tasks${query({ ...params.value, page: next, per_page: perPage })}`);
        if (token !== loadToken) return;
        items.value = more ? [...items.value, ...data.items] : data.items;
        total.value = data.pagination.total;
        page.value = perPage > 25 ? Math.ceil(data.items.length / 25) : data.pagination.current_page;
        lastPage.value = perPage > 25 ? Math.ceil(data.pagination.total / 25) : data.pagination.last_page;
        error.value = null;
        memory.set(key, { ...(memory.get(key) ?? {}), pages: page.value });
    } catch (e) {
        if (token === loadToken) error.value = e;
    } finally {
        if (token === loadToken) busy.value = false;
    }
}

function pick(value) {
    status.value = value;
    remember();
    memory.set(key, { ...(memory.get(key) ?? {}), pages: 1, scroll: 0 });
    saved.pages = 1;
    items.value = null;
    followUps.value = null;
    load();
}

function onSearch() {
    remember();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
        saved.pages = 1;
        load();
    }, 300);
}

const emptyText = computed(() => {
    if (search.value.trim()) return 'No request matches your search.';
    if (status.value === 'active') return 'No open requests. 🎉';
    if (status.value === 'followups') return 'Nothing overdue or due today. 🎉';
    return 'No requests here.';
});

const subtitle = computed(() => (items.value ? `${total.value} ${total.value === 1 ? 'request' : 'requests'}` : ''));

onMounted(async () => {
    if (!allowed) return;
    await load();
    await nextTick();
    restoreScroll(shell.value?.content, key);
});
onBeforeUnmount(() => clearTimeout(searchTimer));
</script>

<template>
    <Shell ref="shell" tab="requests" title="Requests" :subtitle="subtitle">
        <div v-if="!allowed" class="empty">
            <p>Your account can’t see customer requests yet. Ask an administrator for the Requests permissions.</p>
        </div>
        <template v-else>
            <label class="searchbar">
                <Icon name="search" />
                <input v-model="search" type="search" placeholder="Customer, phone or #number" enterkeyhint="search" @input="onSearch" />
            </label>
            <div class="filter-chips is-full">
                <button v-for="[value, label] in STATUSES" :key="value" type="button" class="chip-btn" :class="{ 'is-active': status === value }" @click="pick(value)">
                    {{ label }}
                </button>
            </div>

            <ErrorBox v-if="error && !items" :error="error" @retry="render()" />
            <Loading v-else-if="!items" />
            <div v-else-if="items.length === 0" class="empty"><p>{{ emptyText }}</p></div>
            <template v-else>
                <template v-if="status === 'followups' && followUps">
                <template v-for="[k, label] in SECTIONS" :key="k">
                    <template v-if="followUps[k].length">
                    <h2 class="section-title">{{ label }} · {{ followUps[k].length }}</h2>
                    <div class="list">
                    <a v-for="r in followUps[k]" :key="r.id" class="row request-row" :class="{ 'is-boss': r.from_flamur || r.from_vesa }" data-link :href="`/requests/${r.id}`">
                        <div class="row-main">
                            <div class="row-title">
                                <span class="request-id">#{{ r.id }}</span> {{ r.customer_name }}
                                <span v-if="r.from_flamur" class="pill is-boss">From Flamur</span>
                                <span v-if="r.from_vesa" class="pill is-boss">From Vesa</span>
                                <span v-if="r.urgent" class="pill is-urgent">Urgent</span>
                                <span v-if="r.spam" class="pill is-spam"><Icon name="spam" /> Spam</span>
                                <span v-if="r.reply_pending" class="pill is-reply">Replied</span>
                                <span v-if="r.offers_count" class="pill is-green">{{ r.offers_count }} {{ r.offers_count === 1 ? 'offer' : 'offers' }}</span>
                            </div>
                            <div class="row-sub request-meta">
                                <StatusPill :status="r.status" />
                                <span v-if="r.type" class="pill">{{ r.type.name }}</span>
                                <span>{{ r.source.name }}</span>
                                <span v-if="r.assigned_to">· {{ r.assigned_to.id === state.profile.id ? 'You' : r.assigned_to.name }}</span>
                            </div>
                            <div v-if="destinationNames(r) || r.specific_hotel" class="row-sub">{{ [r.combo ? 'Combo' : null, destinationNames(r), r.specific_hotel].filter(Boolean).join(' · ') }}</div>
                            <div v-if="r.next_action && !r.status.finished" class="row-sub">
                                <strong>{{ r.next_action }}</strong><template v-if="r.next_action_due_at"> · <span class="due" :class="`is-${r.due_state}`">{{ dueText(r) }}</span></template>
                            </div>
                            <div v-if="r.description" class="row-sub request-desc">{{ r.description }}</div>
                            <div class="row-sub">{{ r.created_at }}</div>
                        </div>
                        <span class="row-chevron"><Icon name="chevron" /></span>
                    </a>
                </div>
                    </template>
                </template>
                </template>
                <template v-else>
                <div class="list">
                    <a v-for="r in items" :key="r.id" class="row request-row" :class="{ 'is-boss': r.from_flamur || r.from_vesa }" data-link :href="`/requests/${r.id}`">
                        <div class="row-main">
                            <div class="row-title">
                                <span class="request-id">#{{ r.id }}</span> {{ r.customer_name }}
                                <span v-if="r.from_flamur" class="pill is-boss">From Flamur</span>
                                <span v-if="r.from_vesa" class="pill is-boss">From Vesa</span>
                                <span v-if="r.urgent" class="pill is-urgent">Urgent</span>
                                <span v-if="r.spam" class="pill is-spam"><Icon name="spam" /> Spam</span>
                                <span v-if="r.reply_pending" class="pill is-reply">Replied</span>
                                <span v-if="r.offers_count" class="pill is-green">{{ r.offers_count }} {{ r.offers_count === 1 ? 'offer' : 'offers' }}</span>
                            </div>
                            <div class="row-sub request-meta">
                                <StatusPill :status="r.status" />
                                <span v-if="r.type" class="pill">{{ r.type.name }}</span>
                                <span>{{ r.source.name }}</span>
                                <span v-if="r.assigned_to">· {{ r.assigned_to.id === state.profile.id ? 'You' : r.assigned_to.name }}</span>
                            </div>
                            <div v-if="destinationNames(r) || r.specific_hotel" class="row-sub">{{ [r.combo ? 'Combo' : null, destinationNames(r), r.specific_hotel].filter(Boolean).join(' · ') }}</div>
                            <div v-if="r.next_action && !r.status.finished" class="row-sub">
                                <strong>{{ r.next_action }}</strong><template v-if="r.next_action_due_at"> · <span class="due" :class="`is-${r.due_state}`">{{ dueText(r) }}</span></template>
                            </div>
                            <div v-if="r.description" class="row-sub request-desc">{{ r.description }}</div>
                            <div class="row-sub">{{ r.created_at }}</div>
                        </div>
                        <span class="row-chevron"><Icon name="chevron" /></span>
                    </a>
                </div>
                </template>
                <button v-if="page < lastPage" type="button" class="btn btn-secondary btn-block" :class="{ 'is-busy': busy }" :disabled="busy" @click="load({ more: true })">
                    Show more
                </button>
            </template>
        </template>
    </Shell>
</template>
