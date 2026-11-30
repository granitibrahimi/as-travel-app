<script setup>
// The B2B app's confirmDialog() / choiceDialog(): the app's own sheet instead of
// the browser's confirm().
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { state } from '../store';

const closing = ref(false);
const first = ref(null);
/** pickDialog(): the checked items' keys. */
const picked = ref([]);
/** textDialog(): the typed text. */
const text = ref('');
/** formDialog(): the values by field key (dates as yyyy-mm-dd for the input). */
const form = ref({});
const isoDate = (dmy) => {
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(dmy ?? '');
    return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};
const dmyDate = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
    return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
};
const visibleFields = () => (state.dialog?.fields ?? []).filter((f) => !f.showIf || f.showIf(form.value));
const formReady = () =>
    visibleFields().every((f) => !f.required || (f.type === 'checkbox' ? form.value[f.key] === true : String(form.value[f.key] ?? '').trim() !== ''));
function submitForm() {
    const values = {};
    for (const f of visibleFields()) {
        const v = form.value[f.key];
        values[f.key] = f.type === 'date' ? dmyDate(v) || null : f.type === 'checkbox' ? Boolean(v) : typeof v === 'string' ? v.trim() : v ?? null;
    }
    close(values);
}
const allPicked = () => picked.value.length === state.dialog.items.length;
const toggleAll = () => (picked.value = allPicked() ? [] : state.dialog.items.map((i) => i.key));

function close(answer) {
    const dialog = state.dialog;
    if (!dialog || closing.value) return;
    closing.value = true;
    dialog.resolve(answer);
    setTimeout(() => {
        closing.value = false;
        if (state.dialog === dialog) state.dialog = null;
    }, 150);
}

const cancel = () => close(state.dialog?.kind === 'confirm' ? false : null); // pick and choice: null
const onKey = (event) => {
    if (event.key === 'Escape' && state.dialog) cancel();
};

watch(
    () => state.dialog,
    async (dialog) => {
        if (!dialog) return;
        picked.value = [];
        text.value = '';
        form.value = Object.fromEntries(
            (dialog.fields ?? []).map((f) => [f.key, f.type === 'date' ? isoDate(f.value) : f.type === 'checkbox' ? Boolean(f.value) : f.value ?? '']),
        );
        await nextTick();
        (Array.isArray(first.value) ? first.value[0] : first.value)?.focus();
    },
);
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<template>
    <Teleport to="body">
        <div v-if="state.dialog" class="confirm" :class="{ 'is-closing': closing }" role="dialog" aria-modal="true">
            <div class="confirm-backdrop" @click="cancel" />
            <div class="confirm-panel" :class="{ 'has-close': state.dialog.kind === 'choice' }">
                <button v-if="state.dialog.kind === 'choice'" type="button" class="confirm-close" aria-label="Close" @click="close(null)">
                    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
                </button>
                <h2 class="confirm-title">{{ state.dialog.title }}</h2>
                <p v-if="state.dialog.message" class="confirm-message">{{ state.dialog.message }}</p>
                <div v-if="state.dialog.kind === 'confirm'" class="confirm-actions">
                    <button type="button" class="btn btn-secondary" @click="close(false)">{{ state.dialog.cancelLabel }}</button>
                    <button
                        ref="first"
                        type="button"
                        class="btn"
                        :class="state.dialog.danger ? 'btn-confirm-danger' : 'btn-primary'"
                        @click="close(true)"
                    >
                        {{ state.dialog.confirmLabel }}
                    </button>
                </div>
                <template v-else-if="state.dialog.kind === 'pick'">
                    <div class="pick-list">
                        <label v-for="item in state.dialog.items" :key="item.key" class="pick-item" :class="{ 'is-picked': picked.includes(item.key) }">
                            <input v-model="picked" type="checkbox" :value="item.key" />
                            <span class="pick-label">{{ item.label }}</span>
                            <span v-if="item.detail" class="pick-detail">{{ item.detail }}</span>
                        </label>
                        <button v-if="state.dialog.items.length > 1" type="button" class="pick-all" @click="toggleAll">
                            {{ allPicked() ? 'Clear all' : 'Select all' }}
                        </button>
                    </div>
                    <div class="confirm-actions">
                        <button ref="first" type="button" class="btn btn-secondary" @click="close(null)">{{ state.dialog.cancelLabel }}</button>
                        <button
                            type="button"
                            class="btn"
                            :class="state.dialog.danger ? 'btn-confirm-danger' : 'btn-primary'"
                            :disabled="picked.length === 0"
                            @click="close([...picked])"
                        >
                            {{ state.dialog.confirmLabel }}
                        </button>
                    </div>
                </template>
                <template v-else-if="state.dialog.kind === 'text'">
                    <label class="field">
                        <span v-if="state.dialog.label">{{ state.dialog.label }}</span>
                        <textarea ref="first" v-model="text" rows="8" :placeholder="state.dialog.placeholder" />
                    </label>
                    <div class="confirm-actions">
                        <button type="button" class="btn btn-secondary" @click="close(null)">{{ state.dialog.cancelLabel }}</button>
                        <button
                            type="button"
                            class="btn btn-primary"
                            :disabled="state.dialog.required && !text.trim()"
                            @click="close(text.trim())"
                        >
                            {{ state.dialog.confirmLabel }}
                        </button>
                    </div>
                </template>
                <form v-else-if="state.dialog.kind === 'form'" class="dialog-form" @submit.prevent="formReady() && submitForm()">
                    <template v-for="(f, i) in visibleFields()" :key="f.key">
                        <label v-if="f.type === 'checkbox'" class="check-field">
                            <input v-model="form[f.key]" type="checkbox" />
                            <span>{{ f.label }}</span>
                        </label>
                        <label v-else class="field">
                            <span v-if="f.label">{{ f.label }}</span>
                            <textarea v-if="f.type === 'textarea'" :ref="i === 0 ? 'first' : undefined" v-model="form[f.key]" rows="4" :placeholder="f.placeholder" />
                            <select v-else-if="f.type === 'select'" v-model="form[f.key]">
                                <option v-if="!f.required" value="">—</option>
                                <option v-for="o in f.options" :key="o.value" :value="o.value">{{ o.label }}</option>
                            </select>
                            <input
                                v-else
                                :ref="i === 0 ? 'first' : undefined"
                                v-model="form[f.key]"
                                :type="f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'"
                                :inputmode="f.type === 'number' ? 'decimal' : undefined"
                                :step="f.type === 'number' ? 'any' : undefined"
                                :placeholder="f.placeholder"
                                :list="f.suggestions ? `dl-${f.key}` : undefined"
                            />
                            <datalist v-if="f.suggestions" :id="`dl-${f.key}`">
                                <option v-for="s in f.suggestions" :key="s" :value="s" />
                            </datalist>
                            <small v-if="f.hint" class="field-hint">{{ f.hint }}</small>
                        </label>
                    </template>
                    <div class="confirm-actions">
                        <button type="button" class="btn btn-secondary" @click="close(null)">{{ state.dialog.cancelLabel }}</button>
                        <button type="submit" class="btn" :class="state.dialog.danger ? 'btn-confirm-danger' : 'btn-primary'" :disabled="!formReady()">
                            {{ state.dialog.confirmLabel }}
                        </button>
                    </div>
                </form>
                <div v-else class="confirm-actions is-stacked">
                    <button
                        v-for="(c, i) in state.dialog.choices"
                        :key="c.key"
                        :ref="i === 0 ? 'first' : undefined"
                        type="button"
                        class="btn"
                        :class="c.className ?? 'btn-primary'"
                        @click="close(c.key)"
                    >
                        {{ c.label }}
                    </button>
                </div>
            </div>
        </div>
    </Teleport>
</template>
