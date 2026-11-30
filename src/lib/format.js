// Formatting shared by the screens. The API already sends dates as d.m.Y H:i.
import { parsePhoneNumberFromString } from 'libphonenumber-js/min';

/** "Arta Krasniqi" → "AK". */
export const initials = (name) =>
    (name ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => word[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();

/** Pill colour for a request status (Modules\SimpleTasks\Enums\SimpleTaskStatus). */
export const STATUS_PILL = {
    1: 'is-blue', // New
    5: 'is-violet', // In conversation
    6: 'is-amber', // Offer sent
    7: 'is-accent', // Booking pending
    8: 'is-blue', // Reservation support
    10: 'is-green', // Won
    11: 'is-red', // Lost
    12: 'is-green', // Resolved
    13: 'is-muted', // Outcome unknown (old closed request)
};

/** Board stages and outcomes (Modules\SimpleTasks\Enums\SimpleTaskStatus). */
export const STATUS = { NEW: 1, IN_CONVERSATION: 5, OFFER_SENT: 6, BOOKING_PENDING: 7, RESERVATION_SUPPORT: 8, WON: 10, LOST: 11, RESOLVED: 12 };

/**
 * When a request's next action is due: always 24 hours after the last action
 * (next_action_due_at, "d.m.Y H:i"). "Overdue since 29.11 18:15" / "Due today
 * 16:40" / "Due 01.12 09:20".
 */
export const dueText = (task) => {
    const due = task?.next_action_due_at;
    if (!due) return '';
    const when = `${due.slice(0, 5)} ${due.slice(11, 16)}`;
    if (task.due_state === 'overdue') return `Overdue since ${when}`;
    if (task.due_state === 'today') return `Due today ${due.slice(11, 16)}`;
    return `Due ${when}`;
};

/** Today as d.m.Y. */
export const today = () => {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};

/** The request's destinations as one line (older requests have a single one). */
export const destinationNames = (task) =>
    (task?.parent_destinations ?? (task?.parent_destination ? [task.parent_destination] : [])).map((d) => d.name).join(', ');

/**
 * Phone numbers are stored as digits with the country code (37744159481);
 * shown as +377 44 159 481. Anything else is returned unchanged.
 */
export const formatPhone = (contact) => {
    const value = (contact ?? '').trim();
    if (!/^\+?\d{7,15}$/.test(value.replace(/[\s().\-/]/g, ''))) return contact;
    const digits = value.replace(/\D/g, '').replace(/^00/, '');
    return parsePhoneNumberFromString(`+${digits}`)?.formatInternational() ?? contact;
};

/** A phone number or e-mail as a link the phone can open, or null. */
export const contactLink = (contact) => {
    const value = (contact ?? '').trim();
    if (!value) return null;
    if (/^\S+@\S+\.\S+$/.test(value)) return `mailto:${value}`;
    // Stored numbers are digits with country code: dial them with "+".
    if (/^\d{7,15}$/.test(value)) return `tel:+${value}`;
    const digits = value.replace(/[^\d+]/g, '');
    return digits.length >= 6 ? `tel:${digits}` : null;
};

/** WhatsApp chat link for a phone number, or null. */
export const whatsappLink = (contact) => {
    const digits = (contact ?? '').replace(/\D/g, '');
    return digits.length >= 8 && !/@/.test(contact) ? `https://wa.me/${digits.replace(/^00/, '')}` : null;
};
