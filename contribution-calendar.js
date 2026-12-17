const palette = ['#edd5a2', '#fac46a', '#ffb034', '#ed8a24', '#df6e23'];
const dayMs = 24 * 60 * 60 * 1000;
const publicUrl = 'https://github-contributions-api.jogruber.de/v4/Crisostomo104';
const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

function yearRange(year, now) {
    const from = new Date(Date.UTC(year, 0, 1));
    const to = year === now.getUTCFullYear() ? now : new Date(Date.UTC(year, 11, 31, 23, 59, 59));
    return { from, to };
}

function calendarYears(years, selectedYear, currentYear) {
    return [...new Set([currentYear, selectedYear, ...years])]
        .filter(year => Number.isInteger(year) && year >= 2008 && year <= currentYear)
        .sort((a, b) => b - a);
}

async function fetchPublicCalendar(options) {
    const response = await fetch(publicUrl, options);
    if (!response.ok) throw new Error(`Public calendar returned HTTP ${response.status}`);

    const result = await response.json();
    if (!result.total || !Array.isArray(result.contributions)) {
        throw new Error('Public calendar returned an invalid response');
    }

    return { days: result.contributions, years: Object.keys(result.total).map(Number) };
}

function renderCalendar(days, from, to, year) {
    const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
    const offset = from.getUTCDay();
    const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
    const counts = new Map();
    for (const { date, count } of days) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isSafeInteger(count) || count < 0) continue;
        const time = Date.parse(date);
        if (time >= start && time <= end && new Date(time).toISOString().startsWith(date)) {
            counts.set(time, count);
        }
    }
    if (!counts.size) throw new Error('No calendar days found for the requested period');

    const max = Math.max(1, ...counts.values());
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    const cell = 10;
    const step = 12;
    const left = 27;
    const top = 20;
    const width = left + (Math.floor(((end - start) / dayMs + offset) / 7) + 1) * step;
    const height = top + 7 * step;
    const description = `${total} contribution${total === 1 ? '' : 's'} ${year ? `in ${year}` : 'in the last year'}`;
    const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title">`,
        `<title id="title">${description}</title>`,
        '<style>text{fill:#6e5137;font:11px Arial,sans-serif}rect{shape-rendering:crispEdges}</style>',
    ];
    for (const [label, weekday] of [['Mon', 1], ['Wed', 3], ['Fri', 5]]) {
        svg.push(`<text x="0" y="${top + weekday * step + cell - 1}">${label}</text>`);
    }

    let previousLabelX = -Infinity;
    for (let time = start; time <= end; time += dayMs) {
        const date = new Date(time);
        const column = Math.floor(((time - start) / dayMs + offset) / 7);
        const x = left + column * step;
        if (date.getUTCDate() === 1 || time === start) {
            const labelX = Math.max(x, previousLabelX + 24);
            if (labelX <= width - 24) {
                svg.push(`<text x="${labelX}" y="12">${monthFormat.format(date)}</text>`);
                previousLabelX = labelX;
            }
        }

        const count = counts.get(time);
        if (count === undefined) continue;
        const y = top + date.getUTCDay() * step;
        const color = palette[Math.ceil((count / max) * 4)];
        const label = `${count} contribution${count === 1 ? '' : 's'} on ${date.toISOString().slice(0, 10)}`;
        svg.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${color}"><title>${label}</title></rect>`);
    }
    svg.push('</svg>');
    return { svg: svg.join(''), total };
}

const contributionCalendar = { dayMs, palette, fetchPublicCalendar, renderCalendar, yearRange, calendarYears };

if (typeof module !== 'undefined' && module.exports) {
    module.exports = contributionCalendar;
}
