const TIME_FORMAT: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

const isToday = (date: Date) => date.toDateString() === new Date().toDateString();

const formatDate = (date: Date) => date.toLocaleDateString([], {
    day: '2-digit',
    month: '2-digit',
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
});

// Chat list: time for today, date for older messages.
export const formatListTime = (time?: string) => {
    if (!time) {
        return '';
    }
    const date = new Date(time);
    return isToday(date) ? date.toLocaleTimeString([], TIME_FORMAT) : formatDate(date);
};

// Message: time, with the date in front if it was not sent today.
export const formatMessageTime = (time?: string) => {
    if (!time) {
        return '';
    }
    const date = new Date(time);
    const timeText = date.toLocaleTimeString([], TIME_FORMAT);
    return isToday(date) ? timeText : `${formatDate(date)}, ${timeText}`;
};
