// Formatting shared by the screens. The API already sends dates as d.m.Y H:i.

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

/** "Overdue since 28.11.2026" / "Due today" / "Due 02.12.2026" for a request's next action. */
export const dueText = (task) => {
    if (!task?.next_action_due_on) return '';
    if (task.due_state === 'overdue') return `Overdue since ${task.next_action_due_on}`;
    if (task.due_state === 'today') return 'Due today';
    return `Due ${task.next_action_due_on}`;
};

/** Today as d.m.Y. */
export const today = () => {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};

/** The request's destinations as one line (older requests have a single one). */
export const destinationNames = (task) =>
    (task?.parent_destinations ?? (task?.parent_destination ? [task.parent_destination] : [])).map((d) => d.name).join(', ');

/** A phone number or e-mail as a link the phone can open, or null. */
export const contactLink = (contact) => {
    const value = (contact ?? '').trim();
    if (!value) return null;
    if (/^\S+@\S+\.\S+$/.test(value)) return `mailto:${value}`;
    const digits = value.replace(/[^\d+]/g, '');
    return digits.length >= 6 ? `tel:${digits}` : null;
};

/** WhatsApp chat link for a phone number, or null. */
export const whatsappLink = (contact) => {
    const digits = (contact ?? '').replace(/\D/g, '');
    return digits.length >= 8 && !/@/.test(contact) ? `https://wa.me/${digits.replace(/^00/, '')}` : null;
};
