<script setup>
// /requests/{id} — one customer request: who and how to reach them, what they
// asked, its stage with the next action and due date, the offers sent, and its
// history. The buttons follow the board (simpleTasks.changeStatus): New →
// "I replied" (In conversation) or "Add offer" (Offer sent, follow-up due 24
// hours later); Offer sent → "Customer accepted" (Booking pending) or
// "Revised offer" (back to In conversation); Booking pending → "Won";
// Reservation support → "Resolved". Every active request can be "Lost", get a
// new next action, or be flagged "Customer replied". Completed ones reopen.
// The due time is always 24 hours after the last action (set by the API).
// "Spam" is a flag; "Assign" picks the agent (simpleTasks.assign).
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import ErrorBox from '../components/ErrorBox.vue';
import Icon from '../components/Icon';
import Loading from '../components/Loading.vue';
import Shell from '../components/Shell.vue';
import StatusPill from '../components/StatusPill.vue';
import { api } from '../lib/api';
import { STATUS, contactLink, destinationNames, dueText, formatPhone, today, whatsappLink } from '../lib/format';
import { can, choiceDialog, confirmDialog, formDialog, navigate, refreshScreen, render, restoreScroll, state, textDialog, toast } from '../store';

const props = defineProps({ params: Array, path: String, tab: String });
const id = Number(props.params[0]);
const shell = ref(null);
const task = shallowRef(null);
const options = shallowRef(null);
const error = shallowRef(null);
const busy = ref(false);

const canChangeStatus = computed(() => can('simpleTasks.changeStatus'));
const canFlag = computed(() => canChangeStatus.value || can('simpleTasks.edit'));
const canAssign = computed(() => can('simpleTasks.assign'));
const finished = computed(() => task.value?.status.finished);
const stage = computed(() => task.value?.status.id);
const isSupport = computed(() => task.value?.kind?.id === 2);
const call = computed(() => contactLink(task.value?.customer_contact));
const whatsapp = computed(() => whatsappLink(task.value?.customer_contact));
const history = computed(() => [...(task.value?.history ?? [])].reverse());
const lastOffer = computed(() => task.value?.offers?.at(-1));

/** Runs one change against the API, then reloads the screen. */
async function run(path, method, body, done) {
    busy.value = true;
    try {
        await api(`/simple-tasks/${id}${path}`, { method, body });
        toast(done);
        refreshScreen();
    } catch (e) {
        toast(e.message);
        busy.value = false;
    }
}

async function loadOptions() {
    if (!options.value) options.value = await api('/simple-tasks/options');
    return options.value;
}

const nextActionField = (value, label = 'Next action') => ({
    key: 'next_action',
    label,
    type: 'text',
    value,
    required: true,
    suggestions: options.value?.next_actions ?? [],
});

// New → In conversation: the agent has replied and is collecting details.
const startConversation = () =>
    run('/start', 'POST', {}, 'Moved to In conversation.');

// Add offer: the agent pastes an offer as sent. The request moves to Offer sent
// with "Follow up on offer", due 24 hours later.
async function addOffer() {
    const n = (task.value.offers?.length ?? 0) + 1;
    const values = await formDialog({
        title: `Offer ${n}`,
        message: `Paste the offer exactly as you sent it to ${task.value.customer_name}. Follow-up is due 24 hours from now.`,
        fields: [
            { key: 'offer_text', label: 'Offer sent to the customer', type: 'textarea', placeholder: 'Paste the offer text here…', required: true },
            { key: 'label', label: 'Option name', type: 'text', placeholder: `Option ${String.fromCharCode(64 + n)}` },
            { key: 'price', label: 'Price (EUR)', type: 'number' },
        ],
        confirmLabel: 'Save offer',
    });
    if (!values) return;
    await run('/offers', 'POST', { ...values, label: values.label || `Option ${String.fromCharCode(64 + n)}`, currency: 'EUR' }, 'Offer saved. Request is in Offer sent.');
}

// Offer sent → Booking pending: the customer accepted one of the offers.
async function acceptOffer() {
    const offers = (task.value.offers ?? []).filter((o) => o.id);
    let offerId = lastOffer.value?.id ?? null;
    if (offers.length > 1) {
        const picked = await choiceDialog({
            title: 'Which offer did the customer accept?',
            choices: [...offers].reverse().map((o, i) => ({
                key: o.id,
                label: [o.label ?? `Offer ${offers.length - i}`, o.price ? `${o.price} ${o.currency ?? 'EUR'}` : null, o.created_at].filter(Boolean).join(' · '),
                className: i === 0 ? 'btn-primary' : 'btn-secondary',
            })),
        });
        if (picked === null) return;
        offerId = picked;
    } else if (!(await confirmDialog({ title: 'Customer accepted?', message: 'The request moves to Booking pending with "Confirm booking", due 24 hours from now.', confirmLabel: 'Accepted' }))) {
        return;
    }
    await run('/accept', 'POST', { offer_id: offerId }, 'Moved to Booking pending.');
}

// Offer sent → In conversation: the customer wants changes.
async function revisedOffer() {
    await loadOptions().catch(() => {});
    const values = await formDialog({
        title: 'Customer wants changes',
        message: 'The request goes back to In conversation. It returns to Offer sent when you add the new offer.',
        fields: [nextActionField('Prepare revised offer')],
        confirmLabel: 'Back to In conversation',
    });
    if (!values) return;
    await run('/status', 'PUT', { status: STATUS.IN_CONVERSATION, ...values }, 'Moved to In conversation.');
}

// Move to another active stage (e.g. back to Offer sent, or to Reservation support).
async function moveTo() {
    const opts = await loadOptions().catch(() => null);
    const stages = (opts?.statuses ?? []).filter((s) => !s.finished && s.id !== stage.value && (!isSupport.value || s.id === STATUS.RESERVATION_SUPPORT));
    if (!stages.length) return;
    const picked = await choiceDialog({
        title: 'Move to',
        choices: stages.map((s) => ({ key: s.id, label: s.name, className: 'btn-secondary' })),
    });
    if (picked === null) return;
    const values = await formDialog({
        title: stages.find((s) => s.id === picked).name,
        fields: [nextActionField(task.value.next_action ?? '')],
        confirmLabel: 'Move',
    });
    if (!values) return;
    await run('/status', 'PUT', { status: picked, ...values }, 'Request moved.');
}

// Next action and due date (every active request has both).
async function setFollowUp() {
    await loadOptions().catch(() => {});
    const values = await formDialog({
        title: 'Next action',
        message: 'What happens next on this request. It is due 24 hours after the last action.',
        fields: [nextActionField(task.value.next_action ?? '')],
    });
    if (!values) return;
    await run('/follow-up', 'PUT', values, 'Next action saved.');
}

// Customer replied (manual flag for channels without WhatsApp), and clearing it.
async function flagReply() {
    const note = await textDialog({
        title: 'Customer replied',
        message: `Flags the request for ${task.value.assigned_to?.name ?? 'its owner'} as "Reply to customer".`,
        label: 'What did they say? (optional)',
        confirmLabel: 'Flag reply',
        required: false,
    });
    if (note === null) return;
    await run('/reply', 'PUT', { pending: true, note: note || null }, 'Reply flagged.');
}
const clearReply = () => run('/reply', 'PUT', { pending: false }, 'Reply handled.');

// Completed outcomes: Won (booking pending), Lost (sales), Resolved (support).
async function won() {
    const values = await formDialog({
        title: 'Won',
        message: 'The booking is confirmed and the agency\'s payment condition is met.',
        fields: [
            { key: 'booking_reference', label: 'Booking reference (invoice number)', type: 'text', required: true },
            { key: 'sale_value', label: 'Sale value', type: 'number', value: lastOffer.value?.accepted_at ? lastOffer.value.price ?? '' : '', required: true },
            { key: 'sale_currency', label: 'Currency', type: 'select', value: 'EUR', required: true, options: ['EUR', 'USD', 'CHF', 'GBP'].map((c) => ({ value: c, label: c })) },
            { key: 'confirmed_on', label: 'Confirmed on', type: 'date', value: today(), required: true },
            { key: 'payment_received', label: 'Payment condition met', type: 'checkbox', required: true },
        ],
        confirmLabel: 'Mark as Won',
    });
    if (!values) return;
    await run('/complete', 'POST', { outcome: STATUS.WON, ...values }, 'Marked as Won.');
}

async function lost() {
    const opts = await loadOptions().catch(() => null);
    const values = await formDialog({
        title: 'Lost',
        fields: [
            { key: 'lost_reason', label: 'Why was it lost?', type: 'select', required: true, value: '', options: (opts?.lost_reasons ?? []).map((r) => ({ value: r.id, label: r.name })) },
            { key: 'outcome_note', label: 'Note (optional)', type: 'textarea' },
        ],
        confirmLabel: 'Mark as Lost',
        danger: true,
    });
    if (!values) return;
    await run('/complete', 'POST', { outcome: STATUS.LOST, ...values }, 'Marked as Lost.');
}

async function resolved() {
    const values = await formDialog({
        title: 'Resolved',
        fields: [{ key: 'outcome_note', label: 'How was it resolved?', type: 'textarea', required: true }],
        confirmLabel: 'Mark as Resolved',
    });
    if (!values) return;
    await run('/complete', 'POST', { outcome: STATUS.RESOLVED, ...values }, 'Marked as Resolved.');
}

async function supportLabel() {
    const opts = await loadOptions().catch(() => null);
    const current = task.value.support_label?.id;
    const picked = await choiceDialog({
        title: 'Waiting on',
        choices: [
            ...(opts?.support_labels ?? []).map((l) => ({ key: l.id, label: l.name, className: l.id === current ? 'btn-primary' : 'btn-secondary' })),
            ...(current ? [{ key: 'none', label: 'Remove label', className: 'btn-confirm-danger' }] : []),
        ],
    });
    if (picked === null) return;
    await run('/support-label', 'PUT', { support_label: picked === 'none' ? null : picked }, 'Label saved.');
}

// Support request linked to this Won booking.
async function addSupport() {
    const description = await textDialog({
        title: 'Reservation support',
        message: 'A new support request, linked to this booking, in Reservation support.',
        label: 'What does the customer need?',
        confirmLabel: 'Create',
    });
    if (!description) return;
    busy.value = true;
    try {
        const res = await api(`/simple-tasks/${id}/support`, { method: 'POST', body: { description } });
        toast('Support request created.');
        if (res?.id) navigate(`/requests/${res.id}`);
        else refreshScreen();
    } catch (e) {
        toast(e.message);
        busy.value = false;
    }
}

async function reopen() {
    await loadOptions().catch(() => {});
    const values = await formDialog({
        title: 'Reopen the request?',
        message: 'It goes back on the board.',
        fields: [
            {
                key: 'status',
                label: 'Stage',
                type: 'select',
                required: true,
                value: isSupport.value ? STATUS.RESERVATION_SUPPORT : STATUS.IN_CONVERSATION,
                options: (options.value?.statuses ?? []).filter((s) => !s.finished && (!isSupport.value || s.id === STATUS.RESERVATION_SUPPORT)).map((s) => ({ value: s.id, label: s.name })),
            },
            nextActionField(isSupport.value ? 'Help customer' : 'Reply to customer'),
        ],
        confirmLabel: 'Reopen',
    });
    if (!values) return;
    await run('/reopen', 'POST', values, 'Request reopened.');
}

// Spam is a flag, like Urgent: the status stays as it is.
async function toggleSpam() {
    const on = !task.value.spam;
    const ok = await confirmDialog(on
        ? { title: 'Mark as spam?', message: 'The request keeps its stage and gets the Spam flag. Reports leave it out.', confirmLabel: 'Spam', danger: true }
        : { title: 'Remove the Spam flag?', message: 'The request is no longer marked as spam.', confirmLabel: 'Not spam' });
    if (!ok) return;
    await run('/spam', 'PUT', { spam: on }, on ? 'Marked as spam.' : 'Spam flag removed.');
}

async function assign() {
    busy.value = true;
    let agents;
    try {
        agents = (await api('/simple-tasks/options')).agents;
    } catch (e) {
        toast(e.message);
        busy.value = false;
        return;
    }
    busy.value = false;
    const current = task.value.assigned_to?.id;
    const me = agents.find((a) => a.id === state.profile.id);
    const choices = [
        ...(me && current !== me.id ? [{ key: me.id, label: 'Assign to me', className: 'btn-primary' }] : []),
        ...agents.filter((a) => a.id !== current && a.id !== me?.id).map((a) => ({ key: a.id, label: a.name, className: 'btn-secondary' })),
        ...(current ? [{ key: 'none', label: 'Unassign', className: 'btn-confirm-danger' }] : []),
    ];
    if (!choices.length) {
        toast('No other agent can receive requests.');
        return;
    }
    const picked = await choiceDialog({
        title: current ? 'Reassign the request' : 'Assign the request',
        message: current ? `Now with ${task.value.assigned_to.name}.` : 'The agent gets a notification.',
        choices,
    });
    if (picked === null) return;
    busy.value = true;
    try {
        await api(`/simple-tasks/${id}/assignee`, { method: 'PUT', body: { assigned_to: picked === 'none' ? null : picked } });
        toast(picked === 'none' ? 'Request unassigned.' : `Assigned to ${picked === me?.id ? 'you' : choices.find((c) => c.key === picked).label}.`);
        refreshScreen();
    } catch (e) {
        toast(e.message);
        busy.value = false;
    }
}

// Tell the API this request is open here, so the CRM boards show a "working"
// icon on its card: a heartbeat every 30 s while visible, "left" on the way out.
const beat = () => document.visibilityState === 'visible' && api(`/simple-tasks/${id}/viewing`, { method: 'PUT' }).catch(() => {});
let viewingTimer = null;
onMounted(() => {
    beat();
    viewingTimer = setInterval(beat, 30_000);
    document.addEventListener('visibilitychange', beat);
});
onBeforeUnmount(() => {
    clearInterval(viewingTimer);
    document.removeEventListener('visibilitychange', beat);
    api(`/simple-tasks/${id}/viewing`, { method: 'DELETE' }).catch(() => {});
});

onMounted(async () => {
    try {
        task.value = await api(`/simple-tasks/${id}`);
    } catch (e) {
        error.value = e;
        return;
    }
    await nextTick();
    restoreScroll(shell.value?.content, props.path);
});
</script>

<template>
    <Shell ref="shell" tab="requests" :title="`Request #${id}`" :subtitle="task?.customer_name ?? ''" back="/">
        <ErrorBox v-if="error" :error="error" @retry="render()" />
        <Loading v-else-if="!task" />
        <template v-else>
            <section class="request-head">
                <div class="request-head-top">
                    <StatusPill :status="task.status" />
                    <span v-if="task.from_flamur" class="pill is-boss">From Flamur</span>
                    <span v-if="task.from_vesa" class="pill is-boss">From Vesa</span>
                    <span v-if="isSupport" class="pill">Support</span>
                    <span v-if="task.support_label" class="pill is-amber">{{ task.support_label.name }}</span>
                    <span v-if="task.urgent" class="pill is-urgent">Urgent</span>
                    <span v-if="task.spam" class="pill is-spam"><Icon name="spam" /> Spam</span>
                    <span v-if="task.combo" class="pill is-violet">Combo</span>
                    <span v-if="task.type" class="pill">{{ task.type.name }}</span>
                    <span class="request-source">{{ task.source.name }}</span>
                </div>
                <h2>{{ task.customer_name }}</h2>
                <p v-if="task.customer_contact" class="request-contact">{{ formatPhone(task.customer_contact) }}</p>
                <div v-if="call || whatsapp" class="contact-actions">
                    <a v-if="call" :href="call" class="btn btn-secondary"><Icon name="phone" /> {{ call.startsWith('mailto:') ? 'E-mail' : 'Call' }}</a>
                    <a v-if="whatsapp" :href="whatsapp" target="_blank" rel="noopener" class="btn btn-secondary btn-whatsapp">WhatsApp</a>
                </div>
                <div v-if="task.reply_pending" class="reply-banner">
                    <span>Customer replied<template v-if="task.reply_at"> · {{ task.reply_at }}</template></span>
                    <button v-if="canFlag" type="button" class="btn btn-secondary" :disabled="busy" @click="clearReply">Handled</button>
                </div>
                <p v-if="!finished && !task.reply_pending && task.contact?.whatsapp?.waiting_since" class="history-sub">Waiting for reply from: {{ task.contact?.person?.name || task.customer_name }} · {{ task.contact.whatsapp.waiting_since }}</p>
                <button v-if="!finished && (task.next_action || task.next_action_due_at)" type="button" class="next-box" :disabled="!canChangeStatus || busy" @click="setFollowUp">
                    <span class="next-label">Next action</span>
                    <strong>{{ task.next_action || 'No next action' }}</strong>
                    <span v-if="task.next_action_due_at" class="due" :class="`is-${task.due_state}`">{{ dueText(task) }}</span>
                </button>
                <p v-if="task.related_task_id" class="history-sub">Support for booking <a data-link :href="`/requests/${task.related_task_id}`">#{{ task.related_task_id }}</a></p>
            </section>

            <template v-if="task.outcome">
                <h2 class="section-title">{{ task.outcome.status.name }}</h2>
                <div class="details">
                    <div v-if="task.outcome.booking_reference" class="detail"><span>Booking</span><strong>{{ task.outcome.booking_reference }}</strong></div>
                    <div v-if="task.outcome.sale_value !== null" class="detail"><span>Sale value</span><strong>{{ task.outcome.sale_value }} {{ task.outcome.sale_currency }}</strong></div>
                    <div v-if="task.outcome.confirmed_on" class="detail"><span>Confirmed</span><strong>{{ task.outcome.confirmed_on }}</strong></div>
                    <div v-if="task.outcome.lost_reason" class="detail"><span>Reason</span><strong>{{ task.outcome.lost_reason.name }}</strong></div>
                    <div v-if="task.outcome.note" class="detail"><span>Note</span><strong>{{ task.outcome.note }}</strong></div>
                    <div v-if="task.legacy_status" class="detail"><span>Old status</span><strong>{{ task.legacy_status }}</strong></div>
                </div>
            </template>

            <template v-if="task.support_requests?.length">
                <h2 class="section-title">Support requests</h2>
                <div class="list">
                    <a v-for="r in task.support_requests" :key="r.id" class="row" data-link :href="`/requests/${r.id}`">
                        <div class="row-main">
                            <div class="row-title"><span class="request-id">#{{ r.id }}</span> {{ r.description }}</div>
                            <div class="row-sub request-meta"><StatusPill :status="r.status" /></div>
                        </div>
                        <span class="row-chevron"><Icon name="chevron" /></span>
                    </a>
                </div>
            </template>

            <template v-if="task.description">
                <h2 class="section-title">Request</h2>
                <div class="note-card">{{ task.description }}</div>
            </template>

            <template v-if="task.offers?.length">
                <h2 class="section-title">{{ task.offers.length }} {{ task.offers.length === 1 ? 'offer' : 'offers' }} sent</h2>
                <div v-for="(offer, i) in task.offers" :key="offer.id ?? 'legacy'" class="offer-item" :class="{ 'is-accepted': offer.accepted_at }">
                    <div class="history-sub">
                        <span v-if="offer.accepted_at" class="pill is-green">Accepted</span>
                        {{ offer.label || `Offer ${i + 1}` }}<template v-if="offer.price"> · {{ offer.price }} {{ offer.currency ?? 'EUR' }}</template><template v-if="offer.user"> · {{ offer.user }}</template><template v-if="offer.created_at"> · sent {{ offer.created_at }}</template>
                    </div>
                    <div class="note-card">{{ offer.offer_text }}</div>
                </div>
            </template>

            <div class="details">
                <div v-if="destinationNames(task)" class="detail"><span>{{ (task.parent_destinations ?? []).length > 1 ? 'Destinations' : 'Destination' }}</span><strong><template v-if="task.combo">Combo: </template>{{ destinationNames(task) }}</strong></div>
                <div v-if="task.specific_hotel" class="detail"><span>Hotel</span><strong>{{ task.specific_hotel }}</strong></div>
                <div v-if="task.contact?.customers?.length" class="detail"><span>{{ task.contact.customers.length > 1 ? 'Customers' : 'Customer' }}</span><strong>{{ task.contact.customers.map((c) => c.name).join(', ') }}</strong></div>
                <div class="detail"><span>Agent</span><strong>{{ task.assigned_to ? (task.assigned_to.id === state.profile.id ? `You (${task.assigned_to.name})` : task.assigned_to.name) : 'Not assigned' }}</strong></div>
                <div v-if="task.assigned_at" class="detail"><span>Assigned</span><strong>{{ task.assigned_at }}</strong></div>
                <div class="detail"><span>Created</span><strong>{{ task.created_at }}<template v-if="task.created_by"> · {{ task.created_by.name }}</template></strong></div>
                <div v-if="task.finished_at" class="detail"><span>Completed</span><strong>{{ task.finished_at }}<template v-if="task.finished_by"> · {{ task.finished_by.name }}</template></strong></div>
            </div>

            <div v-if="canChangeStatus || canFlag || canAssign" class="request-actions">
                <template v-if="canChangeStatus && !finished">
                    <template v-if="stage === STATUS.NEW">
                        <button type="button" class="btn btn-primary btn-block btn-lg" :disabled="busy" @click="startConversation">I replied</button>
                        <button type="button" class="btn btn-secondary btn-block btn-lg" :disabled="busy" @click="addOffer">Add offer</button>
                    </template>
                    <button v-else-if="stage === STATUS.IN_CONVERSATION" type="button" class="btn btn-primary btn-block btn-lg" :disabled="busy" @click="addOffer">
                        Add {{ task.offers?.length ? 'revised offer' : 'offer' }}
                    </button>
                    <template v-else-if="stage === STATUS.OFFER_SENT">
                        <button type="button" class="btn btn-primary btn-block btn-lg" :disabled="busy" @click="acceptOffer">Customer accepted</button>
                        <div class="btn-row">
                            <button type="button" class="btn btn-secondary" :disabled="busy" @click="revisedOffer">Wants changes</button>
                            <button type="button" class="btn btn-secondary" :disabled="busy" @click="addOffer">Another option</button>
                        </div>
                    </template>
                    <button v-else-if="stage === STATUS.BOOKING_PENDING" type="button" class="btn btn-primary btn-block btn-lg" :disabled="busy" @click="won">Won</button>
                    <template v-else-if="stage === STATUS.RESERVATION_SUPPORT">
                        <button type="button" class="btn btn-primary btn-block btn-lg" :disabled="busy" @click="resolved">Resolved</button>
                        <button type="button" class="btn btn-secondary btn-block" :disabled="busy" @click="supportLabel">{{ task.support_label ? `Waiting on: ${task.support_label.name}` : 'Waiting on…' }}</button>
                    </template>
                    <div class="btn-row">
                        <button type="button" class="btn btn-secondary" :disabled="busy" @click="setFollowUp">Next action</button>
                        <button type="button" class="btn btn-secondary" :disabled="busy" @click="moveTo">Move to…</button>
                    </div>
                    <button v-if="!isSupport" type="button" class="btn btn-secondary btn-block" :disabled="busy" @click="lost">Lost</button>
                </template>
                <button v-if="canFlag && !finished && !task.reply_pending" type="button" class="btn btn-secondary btn-block" :disabled="busy" @click="flagReply">Customer replied</button>
                <button v-if="canAssign && !finished" type="button" class="btn btn-secondary btn-block" :disabled="busy" @click="assign">
                    {{ task.assigned_to ? 'Reassign' : 'Assign' }}
                </button>
                <button v-if="can('simpleTasks.create') && stage === STATUS.WON && !isSupport" type="button" class="btn btn-secondary btn-block" :disabled="busy" @click="addSupport">Reservation support</button>
                <button v-if="canChangeStatus && finished" type="button" class="btn btn-secondary btn-block" :disabled="busy" @click="reopen">Reopen</button>
                <button v-if="canFlag" type="button" class="btn btn-block btn-spam" :class="{ 'is-on': task.spam }" :disabled="busy" @click="toggleSpam">
                    <Icon name="spam" /> {{ task.spam ? 'Flagged as spam · remove' : 'Mark as spam' }}
                </button>
            </div>

            <template v-if="history.length">
                <h2 class="section-title">History</h2>
                <ol class="history">
                    <li v-for="h in history" :key="h.id">
                        <div class="history-title">
                            <strong>{{ h.type }}</strong><template v-if="h.comment">: {{ h.comment }}</template>
                        </div>
                        <div class="history-sub">{{ h.created_at }}<template v-if="h.user"> · {{ h.user }}</template></div>
                    </li>
                </ol>
            </template>
        </template>
    </Shell>
</template>
